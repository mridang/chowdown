/**
 * @packageDocumentation
 *
 * The types of the search module: a cached embedding, the recipe file a
 * search call works from, and what a pass over the library leaves indexed.
 */

import type { embeddings } from './schema';

/** A cached embedding row. */
export type EmbeddingRow = typeof embeddings.$inferSelect;

/** What an embedding is written with: everything but the stored similar list. */
export interface NewEmbedding {
  readonly user_id: number;
  readonly drive_file_id: string;
  readonly title: string;
  readonly modified_time: string | null;
  /** The embedding as a JSON array of numbers. */
  readonly vector: string;
}

/** A recipe file in Drive, as far as search needs to know it. */
export interface SearchFile {
  readonly id: string;
  readonly name: string;
  /** When Drive last saw the file change; missing when Drive did not say. */
  readonly modifiedTime?: string;
}

/** A cached recipe that parses but has no embedding yet. */
export interface UnembeddedRecipe {
  readonly drive_file_id: string;
  readonly name: string;
  readonly source: string;
  readonly modified_time: string | null;
}
