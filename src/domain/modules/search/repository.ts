/**
 * @packageDocumentation
 *
 * Repository for the `embeddings` cache: one vector per recipe, keyed by the
 * Drive file id and stamped with the file's `modified_time` so a recipe is only
 * re-embedded when it actually changes. Writes that also touch the recipes
 * cache (storing and pruning) are the workflows `StoreEmbedding` and
 * `PruneEmbeddings`; this class reads the table and rewrites the stored lists.
 */

import { and, eq } from 'drizzle-orm';

import { chunked } from '@/domain/pure/util/chunk';
import { embeddings } from './schema';
import type { EmbeddingRow } from './model';
import type { Database } from '@/lib/cloudflare';

/** Max statements per D1 batch (kept well under D1's per-batch limit). */
const BATCH_SIZE = 50;

/** Reads and writes the `embeddings` table. */
export class EmbeddingRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /** All cached embeddings for a user. */
  async list(userId: number): Promise<readonly EmbeddingRow[]> {
    return this.db
      .select()
      .from(embeddings)
      .where(eq(embeddings.user_id, userId));
  }

  /**
   * Store each recipe's precomputed similar list (`id -> serialised JSON`).
   * Only the rows passed in are touched; they are written in batches so a
   * refresh is a handful of round trips, not one per recipe.
   */
  async saveSimilarLists(
    userId: number,
    lists: ReadonlyMap<string, string>,
  ): Promise<void> {
    const statements = Array.from(lists, ([driveFileId, json]) =>
      this.db
        .update(embeddings)
        .set({ similar: json })
        .where(
          and(
            eq(embeddings.user_id, userId),
            eq(embeddings.drive_file_id, driveFileId),
          ),
        ),
    );
    // eslint-disable-next-line functional/no-loop-statements -- the batches must run one after another
    for (const [first, ...rest] of chunked(statements, BATCH_SIZE)) {
      if (first) {
        await this.db.batch([first, ...rest]);
      }
    }
  }
}
