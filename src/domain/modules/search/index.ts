/**
 * @packageDocumentation
 *
 * Search: the embedding cache behind "find similar", `find_recipes` and the
 * app's "what to eat?" box. A recipe is turned into a vector with Workers AI
 * when it is written or first seen, the vector is cached in D1, and the
 * nearest recipes of each one are stored with it so the recipe page reads its
 * "Find similar" row in one cheap query. The maths (comparing vectors, ranking,
 * updating stored lists) lives in `@/domain/pure/search`.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * const rows = await services().search.list(userId);
 * await services().search.backfill(userId, 20);
 * ```
 */

export { SearchService } from './service';
export { EmbeddingRepository } from './repository';
export { embeddings } from './schema';
export type {
  EmbeddingRow,
  NewEmbedding,
  SearchFile,
  UnembeddedRecipe,
} from './model';
export type {
  EmbeddingWrites,
  SearchFiles,
  SearchRuntime,
  UnembeddedRecipes,
} from './ports';
