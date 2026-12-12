/**
 * @packageDocumentation
 *
 * Dropping embeddings whose recipe is no longer cached. A documented
 * read-model exception: the delete's subquery reads the `recipes` table
 * (recipes module) while deleting from `embeddings` (search module).
 */

import { and, eq, sql } from 'drizzle-orm';

import { embeddings, recipes } from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';

/** Deletes embeddings that have no cached recipe. */
export class PruneOrphanEmbeddings {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Drop cached embeddings whose recipe is no longer cached. Safe to run beside
   * a save: a recipe written during a sync has its row (and so keeps its
   * embedding), whatever the folder listing taken earlier said. There is no
   * recipe row left to clear `embedded_at` on.
   */
  async run(userId: number): Promise<void> {
    await this.db
      .delete(embeddings)
      .where(
        and(
          eq(embeddings.user_id, userId),
          sql`${embeddings.drive_file_id} not in (select ${recipes.drive_file_id} from ${recipes} where ${recipes.user_id} = ${userId})`,
        ),
      );
  }
}
