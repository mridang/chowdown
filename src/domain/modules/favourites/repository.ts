/**
 * @packageDocumentation
 *
 * Repository for the `favourites` table — the recipes a user has hearted,
 * keyed by Drive file id. Hearts live in D1 (not Drive) so toggling is instant
 * and popularity can be counted here.
 */

import { and, eq } from 'drizzle-orm';

import { favourites } from './schema';
import type { Database } from '@/lib/cloudflare';

/** Reads and writes the `favourites` table. */
export class FavouriteRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /** Whether the user has hearted a given recipe. */
  async isFavourite(userId: number, driveFileId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: favourites.drive_file_id })
      .from(favourites)
      .where(
        and(
          eq(favourites.user_id, userId),
          eq(favourites.drive_file_id, driveFileId),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /** The Drive file ids the user has hearted. */
  async listIds(userId: number): Promise<readonly string[]> {
    const rows = await this.db
      .select({ id: favourites.drive_file_id })
      .from(favourites)
      .where(eq(favourites.user_id, userId));
    return rows.map((r) => r.id);
  }

  /**
   * Add or remove a heart. Idempotent: hearting twice is a no-op, unhearting
   * something that isn't hearted is a no-op. Returns the resulting state.
   */
  async set(
    userId: number,
    driveFileId: string,
    on: boolean,
  ): Promise<boolean> {
    if (on) {
      await this.db
        .insert(favourites)
        .values({
          user_id: userId,
          drive_file_id: driveFileId,
          created_at: new Date().toISOString(),
        })
        .onConflictDoNothing();
      return true;
    }
    await this.db
      .delete(favourites)
      .where(
        and(
          eq(favourites.user_id, userId),
          eq(favourites.drive_file_id, driveFileId),
        ),
      );
    return false;
  }
}
