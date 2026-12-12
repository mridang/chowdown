/**
 * @packageDocumentation
 *
 * Dropping the embeddings of recipe files that are gone from Drive. A
 * documented read-model exception: each batch deletes from the `embeddings`
 * table (search module) and clears `embedded_at` on the recipe rows (recipes
 * module) together.
 */

import { and, eq, inArray } from 'drizzle-orm';

import { chunked } from '@/domain/pure/util/chunk';
import { embeddings, recipes } from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';

/** Deletes the embeddings of files that left the folder. */
export class PruneEmbeddings {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Drop cached embeddings for files that no longer exist in the folder. Works
   * out what to drop here and deletes it a few ids at a time, since D1 limits
   * the parameters in a statement.
   *
   * @param userId - whose embeddings
   * @param keepFileIds - the Drive file ids still in the folder
   */
  async run(userId: number, keepFileIds: readonly string[]): Promise<void> {
    const { db } = this;
    const keep = new Set(keepFileIds);
    const cached = await db
      .select({ id: embeddings.drive_file_id })
      .from(embeddings)
      .where(eq(embeddings.user_id, userId));
    const stale = cached.map((row) => row.id).filter((id) => !keep.has(id));
    // eslint-disable-next-line functional/no-loop-statements -- the batches must run one after another
    for (const ids of chunked(stale)) {
      await db.batch([
        db
          .delete(embeddings)
          .where(
            and(
              eq(embeddings.user_id, userId),
              inArray(embeddings.drive_file_id, ids),
            ),
          ),
        db
          .update(recipes)
          .set({ embedded_at: null })
          .where(
            and(
              eq(recipes.user_id, userId),
              inArray(recipes.drive_file_id, ids),
            ),
          ),
      ]);
    }
  }
}
