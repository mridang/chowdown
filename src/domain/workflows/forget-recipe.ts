/**
 * @packageDocumentation
 *
 * Forgetting one recipe everywhere the cache holds it. A documented read-model
 * exception: the recipe row and its photo addresses (recipes module), its
 * embedding (search module) and the person's heart (favourites module) go in a
 * single `db.batch`, so a failure part-way leaves the recipe whole.
 */

import { and, eq } from 'drizzle-orm';

import { RecipeRepository } from '@/domain/modules/recipes';
import { embeddings, favourites } from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';

/** Removes a recipe's cache rows in one round trip. */
export class ForgetRecipe {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Forget one recipe everywhere the cache holds it: the recipe row, its photo
   * addresses, its embedding and the user's heart, in a single D1 round trip.
   */
  async run(userId: number, driveFileId: string): Promise<void> {
    const { db } = this;
    const [recipe, images] = RecipeRepository.deleteStatements(
      db,
      userId,
      driveFileId,
    );
    await db.batch([
      recipe,
      images,
      db
        .delete(embeddings)
        .where(
          and(
            eq(embeddings.user_id, userId),
            eq(embeddings.drive_file_id, driveFileId),
          ),
        ),
      db
        .delete(favourites)
        .where(
          and(
            eq(favourites.user_id, userId),
            eq(favourites.drive_file_id, driveFileId),
          ),
        ),
    ]);
  }
}
