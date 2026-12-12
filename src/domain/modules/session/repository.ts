/**
 * @packageDocumentation
 *
 * Everything the session module reads and writes: the Better Auth `user` and
 * `session` tables. The repository takes the database in its constructor;
 * nothing here decides anything, it only asks the database.
 */

import { eq, inArray } from 'drizzle-orm';

import { session, user } from './schema';
import type { Database } from '@/lib/cloudflare';

/**
 * The Better Auth sessions of the people who use the app. It finds the sign-in
 * users that point at one of the app's `users` rows and ends their sessions.
 */
export class SessionRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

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
