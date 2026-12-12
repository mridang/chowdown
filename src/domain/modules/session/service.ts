/**
 * @packageDocumentation
 *
 * The rules of ending sessions and finding a person's sign-in ids. The session
 * rows are Better Auth's; this class only asks the repository.
 */

import { SIGN_IN_TABLES } from './model';
import type { SessionRepository } from './repository';

/**
 * Ends sessions and answers which sign-in users belong to an app user. Other
 * modules reach it through a port the composition root satisfies.
 */
export class SessionService {
  /** The sign-in tables Better Auth is configured with. */
  readonly tables = SIGN_IN_TABLES;

  /** @param sessions - the Better Auth `user` and `session` tables */
  constructor(private readonly sessions: SessionRepository) {}

  /**
   * Sign a person out on every device by deleting all their sessions.
   *
   * @param appUserId - the id of the app's own user
   */
  async endAll(appUserId: number): Promise<void> {
    await this.sessions.endAllSessions(appUserId);
  }

  /**
   * The ids Better Auth gave a person, which every OAuth row carries as its
   * `user_id`.
   *
   * @param appUserId - the id of the app's own user
   * @returns the sign-in user ids, empty when the person never signed in
   */
  async authUserIdsOf(appUserId: number): Promise<readonly string[]> {
    return this.sessions.authUserIdsOf(appUserId);
  }
}
