/**
 * @packageDocumentation
 *
 * What the search module needs from outside, as small interfaces it declares
 * itself. The composition root satisfies them from the Drive and recipes
 * services and from the workflows that write the embeddings table together
 * with the recipe cache.
 */

import type { NewEmbedding, UnembeddedRecipe } from './model';

/** Writes that must change the embedding and the recipe's cache row at once. */
export interface EmbeddingWrites {
  /** Store or update one embedding and stamp its recipe as embedded. */
  store(row: Readonly<NewEmbedding>): Promise<void>;
  /** Drop the embeddings of the person's files that are not in `keep`. */
  prune(userId: number, keep: readonly string[]): Promise<void>;
}

/** The recipe files in Drive. */
export interface SearchFiles {
  /** A file's text. */
  read(fileId: string, token: string): Promise<string>;
}

/** The cached recipes that still lack an embedding. */
export interface UnembeddedRecipes {
  /** Up to `limit` of the person's recipes that parse and have no embedding. */
  list(userId: number, limit: number): Promise<readonly UnembeddedRecipe[]>;
}

/** The platform the search module runs on. */
export interface SearchRuntime {
  /** The Worker environment, for the AI binding. */
  env(): CloudflareEnv;
  /** Run work after the response, without waiting for it. */
  background(work: Promise<unknown>): void;
}
