/**
 * @packageDocumentation
 *
 * Everything the identity module reads and writes: the `users` table and the
 * Better Auth sessions of the people who use the app. The repository takes the
 * database in its constructor; nothing here decides anything, it only asks the
 * database.
 */

import { and, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';

import { BACKFILL_LEASE_MS, SYNC_INTERVAL_MS } from './model';
import { session, user, users } from './schema';
import type { ProfileInput, UpsertUserInput, User } from './model';
import type { Database } from '@/lib/cloudflare';

/**
 * The current time as an ISO-8601 string, the format every timestamp column uses.
 */
const stamp = (): string => new Date().toISOString();

/**
 * The `users` table: the per-account record created on first Google sign-in.
 * It holds identity, the sealed Drive refresh token (present only once Drive is
 * connected), the id of the app-managed Recipes folder, the session epoch that
 * makes "sign out everywhere" work, and the two leases that keep the Drive
 * sync and the embeddings backfill to one runner at a time. It also ends the
 * Better Auth sessions of a person.
 */
export class UserRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Insert the user on first sign-in, or refresh their identity fields on
   * return. `google_sub` is the stable key. The refresh token is only
   * overwritten when a new one is supplied (Google omits it on silent re-grants).
   *
   * @param input - what the sign-in brought back
   * @returns the saved row
   */
  async upsert(input: Readonly<UpsertUserInput>): Promise<User> {
    const timestamp = stamp();
    const update: Partial<typeof users.$inferInsert> = {
      email: input.email,
      updated_at: timestamp,
      ...(input.name === undefined ? {} : { name: input.name }),
      ...(input.picture === undefined ? {} : { picture: input.picture }),
      ...(input.refresh_token_enc === undefined
        ? {}
        : { refresh_token_enc: input.refresh_token_enc }),
    };
    const [row] = await this.db
      .insert(users)
      .values({
        google_sub: input.google_sub,
        email: input.email,
        name: input.name ?? null,
        picture: input.picture ?? null,
        refresh_token_enc: input.refresh_token_enc ?? null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .onConflictDoUpdate({ target: users.google_sub, set: update })
      .returning();
    if (!row) {
      throw new Error('Saving the user returned no row');
    }
    return row;
  }

  /**
   * The `users` row for a person who has just signed in through Better Auth:
   * the one already kept under the same email (rows from before Better Auth
   * keep their domains), or a new one with no Google subject, which Better
   * Auth's own account row carries instead.
   *
   * @param input - what the sign-in brought back
   * @returns the existing or new row
   */
  async claim(input: Readonly<ProfileInput>): Promise<User> {
    const [existing] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = lower(${input.email})`)
      .limit(1);
    if (existing) {
      return existing;
    }
    const timestamp = stamp();
    const [row] = await this.db
      .insert(users)
      .values({
        email: input.email,
        name: input.name ?? null,
        picture: input.picture ?? null,
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returning();
    if (!row) {
      throw new Error('Saving the user returned no row');
    }
    return row;
  }

  /**
   * Fetch a user by primary key.
   *
   * @param id - the user's id
   */
  async findById(id: number): Promise<User | undefined> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row;
  }

  /**
   * Store the preferred measurement system, or clear it with null.
   *
   * @param userId - the user's id
   * @param units - `metric`, `us` or `imperial`, or null to clear it
   */
  async setUnits(userId: number, units: string | null): Promise<void> {
    await this.db
      .update(users)
      .set({ units, updated_at: stamp() })
      .where(eq(users.id, userId));
  }

  /**
   * Remember the Drive id of the person's Recipes folder.
   *
   * @param userId - the user's id
   * @param folderId - the folder's Drive id
   */
  async setRecipesFolderId(userId: number, folderId: string): Promise<void> {
    await this.db
      .update(users)
      .set({ recipes_folder_id: folderId, updated_at: stamp() })
      .where(eq(users.id, userId));
  }

  /**
   * Store the sealed Drive refresh token that connecting Drive produced.
   *
   * @param userId - the user's id
   * @param refreshTokenEnc - the sealed token
   */
  async setRefreshToken(
    userId: number,
    refreshTokenEnc: string,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({ refresh_token_enc: refreshTokenEnc, updated_at: stamp() })
      .where(eq(users.id, userId));
  }

  /**
   * Forget a user's stored Drive refresh token. Used when Google rejects it
   * (expired or revoked): the next visit sees no connection and offers to
   * reconnect, which captures a fresh one. `onlyIf` is the sealed value that
   * failed: if the person has reconnected in the meantime, the row holds a
   * newer token and is left alone, so a slow background task can't undo a
   * reconnect.
   *
   * @param userId - the user's id
   * @param onlyIf - clear only while the stored token still equals this
   */
  async clearRefreshToken(userId: number, onlyIf?: string): Promise<void> {
    await this.db
      .update(users)
      .set({ refresh_token_enc: null, updated_at: stamp() })
      .where(
        onlyIf === undefined
          ? eq(users.id, userId)
          : and(eq(users.id, userId), eq(users.refresh_token_enc, onlyIf)),
      );
  }

  /**
   * Refresh the profile fields a sign-in brings back from the provider. Only
   * what was supplied is written, and the caller keeps the e-mail lower-cased.
   *
   * @param userId - the user's id
   * @param input - the fields to write
   */
  async updateProfile(
    userId: number,
    input: Readonly<ProfileInput>,
  ): Promise<void> {
    await this.db
      .update(users)
      .set({
        email: input.email,
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.picture === undefined ? {} : { picture: input.picture }),
        updated_at: stamp(),
      })
      .where(eq(users.id, userId));
  }

  /**
   * The epoch the person's sessions must carry to be honoured, or undefined
   * when the account no longer exists. One small read, for callers that must
   * check a session is still valid but have no use for the rest of the row.
   *
   * @param id - the user's id
   */
  async getSessionEpoch(id: number): Promise<number | undefined> {
    const [row] = await this.db
      .select({ epoch: users.session_epoch })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row?.epoch;
  }

  /**
   * End every session the person has, on every device, by moving to the next
   * epoch: cookies issued under the old one stop being honoured at once.
   *
   * @param id - the user's id
   */
  async bumpSessionEpoch(id: number): Promise<void> {
    await this.db
      .update(users)
      .set({
        session_epoch: sql`${users.session_epoch} + 1`,
        updated_at: stamp(),
      })
      .where(eq(users.id, id));
  }

  /**
   * Try to take the right to start a Drive sync for the person. True means the
   * last sync started over {@link SYNC_INTERVAL_MS} ago (or never) and this
   * caller has just taken the turn; false means one started recently and this
   * caller should skip. It is a single conditional UPDATE, so of several views
   * arriving together exactly one wins.
   *
   * @param userId - the user's id
   * @param at - the time now, a parameter so tests need no clock
   */
  async claimDriveLease(
    userId: number,
    at: Date = new Date(),
  ): Promise<boolean> {
    const cutoff = new Date(at.getTime() - SYNC_INTERVAL_MS).toISOString();
    const result = await this.db
      .update(users)
      .set({ last_synced_at: at.toISOString() })
      .where(
        and(
          eq(users.id, userId),
          or(isNull(users.last_synced_at), lte(users.last_synced_at, cutoff)),
        ),
      )
      .run();
    return result.meta.changes > 0;
  }

  /**
   * Try to take the lease on the embeddings backfill for
   * {@link BACKFILL_LEASE_MS}. True means no one else holds a live lease and
   * this caller now does; false means another request is already doing the job.
   * Same single-UPDATE guarantee as {@link claimDriveLease}. A lease that is
   * never released simply runs out.
   *
   * @param userId - the user's id
   * @param at - the time now, a parameter so tests need no clock
   */
  async claimBackfillLease(
    userId: number,
    at: Date = new Date(),
  ): Promise<boolean> {
    const until = new Date(at.getTime() + BACKFILL_LEASE_MS).toISOString();
    const result = await this.db
      .update(users)
      .set({ backfill_lease_until: until })
      .where(
        and(
          eq(users.id, userId),
          or(
            isNull(users.backfill_lease_until),
            lte(users.backfill_lease_until, at.toISOString()),
          ),
        ),
      )
      .run();
    return result.meta.changes > 0;
  }

  /**
   * Delete every Better Auth session of the app user with this id, by
   * following the link from the sign-in user to the users row. A session is a
   * row Better Auth keeps, so this signs the person out on every device.
   *
   * @param appUserId - the id of the app's own user
   */
  async endAllSessions(appUserId: number): Promise<void> {
    const linked = await this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.appUserId, appUserId));
    if (linked.length > 0) {
      await this.db.delete(session).where(
        inArray(
          session.userId,
          linked.map((row) => row.id),
        ),
      );
    }
  }

  /**
   * The ids Better Auth gave a person, found through the link on the sign-in
   * user. Every OAuth row carries one of them as its `user_id`. A person has
   * one in practice, but the link is not unique, so every match is returned.
   *
   * @param appUserId - the id of the app's own user
   * @returns the sign-in user ids, empty when the person has never signed in
   */
  async authUserIdsOf(appUserId: number): Promise<readonly string[]> {
    const linked = await this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.appUserId, appUserId));
    return linked.map((row) => row.id);
  }
}
