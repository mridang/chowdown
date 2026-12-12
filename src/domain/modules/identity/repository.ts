/**
 * @packageDocumentation
 *
 * The `users` table and the sign-in sessions of the people who use the app. The
 * queries are the functions of `users.ts` and `sessions.ts`; this class binds
 * them to one database.
 */

import { endAllSessions } from './sessions';
import {
  bumpSessionEpoch,
  claimBackfillLease,
  claimDriveLease,
  claimUser,
  clearRefreshToken,
  getSessionEpoch,
  getUserById,
  setRecipesFolderId,
  setRefreshToken,
  setUserUnits,
  updateProfile,
  upsertUser,
} from './users';
import type { User } from './users';
import type { Database } from '@/lib/cloudflare';

/** Reads and writes the `users` table and ends sign-in sessions. */
export class UserRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /** Insert or update the user for a Google account. */
  async upsert(input: Parameters<typeof upsertUser>[1]): Promise<User> {
    return upsertUser(this.db, input);
  }

  /** Fetch a user by primary key. */
  async findById(id: number): Promise<User | undefined> {
    return getUserById(this.db, id);
  }

  /** Store the preferred measurement system, or clear it with null. */
  async setUnits(userId: number, units: string | null): Promise<void> {
    return setUserUnits(this.db, userId, units);
  }

  /** Remember the Drive id of the person's Recipes folder. */
  async setRecipesFolderId(userId: number, folderId: string): Promise<void> {
    return setRecipesFolderId(this.db, userId, folderId);
  }

  /** Store the encrypted Drive refresh token. */
  async setRefreshToken(
    userId: number,
    refreshTokenEnc: string,
  ): Promise<void> {
    return setRefreshToken(this.db, userId, refreshTokenEnc);
  }

  /** Forget the Drive refresh token, only if it is still `onlyIf` when given. */
  async clearRefreshToken(userId: number, onlyIf?: string): Promise<void> {
    return clearRefreshToken(this.db, userId, onlyIf);
  }

  /** Refresh the profile fields from the sign-in. */
  async updateProfile(
    userId: number,
    input: Parameters<typeof updateProfile>[2],
  ): Promise<void> {
    return updateProfile(this.db, userId, input);
  }

  /** The session epoch of a user, if the user exists. */
  async getSessionEpoch(id: number): Promise<number | undefined> {
    return getSessionEpoch(this.db, id);
  }

  /** End every signed session of a user by bumping the epoch. */
  async bumpSessionEpoch(id: number): Promise<void> {
    return bumpSessionEpoch(this.db, id);
  }

  /** Claim the sync lease; true if this caller may sync now. */
  async claimDriveLease(userId: number, at?: Date): Promise<boolean> {
    return claimDriveLease(this.db, userId, at);
  }

  /** Claim the backfill lease; true if this caller may run the backfill now. */
  async claimBackfillLease(userId: number, at?: Date): Promise<boolean> {
    return claimBackfillLease(this.db, userId, at);
  }

  /** The user for an email, created on first sight. */
  async claim(input: Parameters<typeof claimUser>[1]): Promise<User> {
    return claimUser(this.db, input);
  }

  /** Delete every sign-in session of the person with this app user id. */
  async endAllSessions(appUserId: number): Promise<void> {
    return endAllSessions(this.db, appUserId);
  }
}
