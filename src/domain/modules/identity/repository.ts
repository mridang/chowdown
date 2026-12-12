/**
 * @packageDocumentation
 *
 * Everything the identity module reads and writes: the `users` table and the
 * Better Auth sessions of the people who use the app, and the OAuth tables that
 * say which assistants a person has connected. Each repository takes the
 * database in its constructor; nothing here decides anything, it only asks the
 * database.
 */

import {
  and,
  desc,
  eq,
  inArray,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { RateLimiter } from '@/utils/limit';
import { systemClock } from '@/utils/clock';
import {
  BACKFILL_LEASE_MS,
  EXPIRED_ROW_GRACE_SECONDS,
  IDLE_CONSENT_SECONDS,
  IDLE_COUNTER_SECONDS,
  SYNC_INTERVAL_MS,
  UNUSED_CLIENT_KEEP_SECONDS,
} from './model';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthConsent,
  oauthRefreshToken,
  session,
  user,
  users,
} from './schema';
import type {
  ConnectedApp,
  ProfileInput,
  Sweeps,
  UpsertUserInput,
  User,
} from './model';
import type { ConnectionNaming } from './ports';
import type { Database } from '@/lib/cloudflare';

const collator = new Intl.Collator();

/**
 * The current time as an ISO-8601 string, the format every timestamp column uses.
 */
const stamp = (): string => new Date().toISOString();

/**
 * The scopes a consent holds. Better Auth stores them as a JSON array of
 * strings; anything that is not one is read as no scopes.
 *
 * @param stored - the `scopes` column of a consent
 */
const scopesOf = (stored: string): readonly string[] => {
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === 'string')
      : [];
  } catch {
    return [];
  }
};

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
}

/**
 * The apps a person has connected, read from Better Auth's OAuth tables: an
 * approval is an `oauth_consent` row, an assistant is an `oauth_client` row, and
 * their tokens are `oauth_access_token` and `oauth_refresh_token` rows. The
 * person a row belongs to is the sign-in user linked to the app's `users` row
 * (`user.app_user_id`), so every query goes through that link.
 */
export class ConnectionRepository {
  /**
   * @param db - the database
   * @param naming - how the OAuth module names an app and records its end
   */
  constructor(
    private readonly db: Database,
    private readonly naming: ConnectionNaming,
  ) {}

  /**
   * The applications a user has approved and not revoked, newest first. An app
   * is listed once: the approvals of one app are shown together (the newest
   * date, the widest access, the latest use of any, and how many there are).
   *
   * @param userId - the app's user id
   * @returns the connected apps
   */
  async listConnectedApps(userId: number): Promise<readonly ConnectedApp[]> {
    const rows = await this.db
      .select({
        consent: oauthConsent,
        name: oauthClient.name,
        icon: oauthClient.icon,
      })
      .from(oauthConsent)
      .innerJoin(user, eq(user.id, oauthConsent.userId))
      .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(eq(user.appUserId, userId))
      .orderBy(desc(oauthConsent.createdAt));
    if (rows.length === 0) {
      return [];
    }
    const issued = await this.db
      .select({
        clientId: oauthAccessToken.clientId,
        lastIssued: sql<number | null>`max(${oauthAccessToken.createdAt})`,
      })
      .from(oauthAccessToken)
      .innerJoin(user, eq(user.id, oauthAccessToken.userId))
      .where(eq(user.appUserId, userId))
      .groupBy(oauthAccessToken.clientId);
    const lastIssuedOf = new Map(
      issued.map((row) => [row.clientId, row.lastIssued] as const),
    );
    return [...Map.groupBy(rows, (r) => r.consent.clientId).values()].flatMap(
      ([newest, ...older]) => {
        if (!newest) {
          return [];
        }
        const all = [newest, ...older];
        const scopes = [
          ...new Set(all.flatMap((r) => scopesOf(r.consent.scopes))),
        ];
        const domain = this.naming.domainOf(newest.consent.clientId);
        const lastUsed = lastIssuedOf.get(newest.consent.clientId);
        return [
          {
            grantId: newest.consent.id,
            name: this.naming.displayName(
              newest.name ?? newest.consent.clientId,
            ),
            scope: scopes.toSorted((a, b) => collator.compare(a, b)),
            installs: all.length,
            domain,
            logoUri: domain === null ? null : (newest.icon ?? null),
            connectedAt: (
              newest.consent.createdAt ?? new Date(0)
            ).toISOString(),
            lastUsedAt:
              lastUsed === null || lastUsed === undefined
                ? null
                : new Date(lastUsed).toISOString(),
          },
        ];
      },
    );
  }

  /**
   * Whether `url` is the picture of an app the user has connected, which is
   * what entitles them to have the image proxy fetch it.
   *
   * @param userId - the app's user id
   * @param url - the picture's address
   * @returns true when the person has connected an app published with that picture
   */
  async userHasConnectedLogo(userId: number, url: string): Promise<boolean> {
    const row = await this.db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .innerJoin(user, eq(user.id, oauthConsent.userId))
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(
        and(
          eq(user.appUserId, userId),
          sql`${oauthConsent.clientId} LIKE 'https://%'`,
          eq(oauthClient.icon, url),
        ),
      )
      .limit(1);
    return row.length > 0;
  }

  /**
   * Disconnect an app: end the approval named and every other approval the
   * user has given the same app, with the tokens issued to it, so every install
   * of it stops working.
   *
   * @param userId - the app's user id
   * @param consentId - the approval to end (the `grantId` of the connected app)
   * @returns whether an approval was ended; false when it is not theirs
   */
  async revokeConnectedApp(
    userId: number,
    consentId: string,
  ): Promise<boolean> {
    const [target] = await this.db
      .select({
        clientId: oauthConsent.clientId,
        userId: oauthConsent.userId,
      })
      .from(oauthConsent)
      .innerJoin(user, eq(user.id, oauthConsent.userId))
      .where(and(eq(oauthConsent.id, consentId), eq(user.appUserId, userId)))
      .limit(1);
    if (!target?.userId) {
      return false;
    }
    const sameApp = and(
      eq(oauthConsent.clientId, target.clientId),
      eq(oauthConsent.userId, target.userId),
    );
    const ended = await this.db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(sameApp);
    await this.db.batch([
      this.db
        .delete(oauthAccessToken)
        .where(
          and(
            eq(oauthAccessToken.clientId, target.clientId),
            eq(oauthAccessToken.userId, target.userId),
          ),
        ),
      this.db
        .delete(oauthRefreshToken)
        .where(
          and(
            eq(oauthRefreshToken.clientId, target.clientId),
            eq(oauthRefreshToken.userId, target.userId),
          ),
        ),
      this.db.delete(oauthConsent).where(sameApp),
    ]);
    this.naming.revoked({
      grantId: consentId,
      userId,
      grants: ended.length,
      reason: 'disconnected_by_user',
    });
    return true;
  }

  /**
   * Delete OAuth rows that are stale at `now`: expired tokens and client
   * assertions, approvals nobody has used for a long time (their tokens end
   * with them), and clients nobody has approved. Safe to run at any time and by
   * several requests at once.
   *
   * @param now - the time now, in Unix seconds
   */
  async purgeOAuthData(
    now: number = Math.floor(Date.now() / 1000),
  ): Promise<void> {
    const expiredBefore = new Date((now - EXPIRED_ROW_GRACE_SECONDS) * 1000);
    const idleBefore = new Date((now - IDLE_CONSENT_SECONDS) * 1000);
    const unusedBefore = new Date((now - UNUSED_CLIENT_KEEP_SECONDS) * 1000);
    const idleAt = idleBefore.getTime();
    const idleApproval = (
      table: typeof oauthAccessToken | typeof oauthRefreshToken,
    ) =>
      sql`(${table.clientId}, ${table.userId}) IN (SELECT ${oauthConsent.clientId}, ${oauthConsent.userId} FROM ${oauthConsent} WHERE ${oauthConsent.updatedAt} < ${idleAt})`;
    await this.db.batch([
      this.db.delete(oauthAccessToken).where(idleApproval(oauthAccessToken)),
      this.db.delete(oauthRefreshToken).where(idleApproval(oauthRefreshToken)),
      this.db
        .delete(oauthAccessToken)
        .where(lt(oauthAccessToken.expiresAt, expiredBefore)),
      this.db
        .delete(oauthRefreshToken)
        .where(lt(oauthRefreshToken.expiresAt, expiredBefore)),
      this.db
        .delete(oauthClientAssertion)
        .where(lt(oauthClientAssertion.expiresAt, expiredBefore)),
      this.db
        .delete(oauthConsent)
        .where(lt(oauthConsent.updatedAt, idleBefore)),
      this.db
        .delete(oauthClient)
        .where(
          and(
            lt(oauthClient.createdAt, unusedBefore),
            notInArray(
              oauthClient.clientId,
              this.db
                .select({ clientId: oauthConsent.clientId })
                .from(oauthConsent),
            ),
            notInArray(
              oauthClient.clientId,
              this.db
                .select({ clientId: oauthRefreshToken.clientId })
                .from(oauthRefreshToken),
            ),
          ),
        ),
    ]);
  }

  /**
   * The clean-ups a request may start in the background: stale OAuth rows and
   * idle rate-limit counters.
   *
   * @returns the two sweeps
   */
  sweeps(): Sweeps {
    return {
      purgeOAuth: async () => this.purgeOAuthData(),
      purgeRateLimits: async () =>
        new RateLimiter(
          new D1RateLimitStore(this.db.$client),
          systemClock,
        ).purge(IDLE_COUNTER_SECONDS),
    };
  }
}
