/**
 * @packageDocumentation
 *
 * Storing one recipe embedding. This is a documented read-model exception to
 * "a workflow imports no tables": the write touches the `embeddings` table of
 * the search module and the `recipes` table of the recipes module in one
 * `db.batch`, so the fact "this recipe has an embedding" can never drift from
 * the embeddings table. It cannot be split without a schema change.
 */

import { and, eq } from 'drizzle-orm';

import { embeddings, recipes } from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';
import type { EmbeddingWrites } from '@/domain/modules/search';

/** What an embedding is stored with. */
export type EmbeddingInput = Parameters<EmbeddingWrites['store']>[0];

/** Writes an embedding and stamps its recipe as embedded, atomically. */
export class StoreEmbedding {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Insert or update a recipe's cached embedding, and stamp the recipe's
   * `embedded_at` in the same batch, so the fact "this recipe has an embedding"
   * can be read from the recipes the page already loads.
   */
  async run(input: Readonly<EmbeddingInput>): Promise<void> {
    const { db } = this;
    await db.batch([
      db
        .insert(embeddings)
        .values(input)
        .onConflictDoUpdate({
          target: [embeddings.user_id, embeddings.drive_file_id],
          set: {
            title: input.title,
            modified_time: input.modified_time,
            vector: input.vector,
          },
        }),
      db
        .update(recipes)
        .set({ embedded_at: new Date().toISOString() })
        .where(
          and(
            eq(recipes.user_id, input.user_id),
            eq(recipes.drive_file_id, input.drive_file_id),
          ),
        ),
    ]);
  }
}
