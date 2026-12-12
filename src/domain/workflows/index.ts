/**
 * @packageDocumentation
 *
 * Business actions that change state in two or more modules, and the read
 * models that join the tables of several. Each is one class with one public
 * method, built in `@/domain/services` from module services; callers reach them
 * through `services().workflows`.
 *
 * The classes that take a database (`StoreEmbedding`, `PruneEmbeddings`,
 * `PruneOrphanEmbeddings`, `ForgetRecipe`, `D1AccountEraser`, `ReadRecipePage`,
 * `ReadAppPage`) are the listed exceptions: each runs SQL that spans the tables
 * of several modules, in one batch, and cannot be split without a schema
 * change.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * await services().workflows.deleteAccount.run(user.id);
 * const outcome = await services().workflows.deleteRecipe.run(user, fileId);
 * ```
 */

export { D1AccountEraser } from './account-eraser';
export { DeleteAccount, type AccountEraser } from './delete-account';
export {
  DeleteRecipe,
  type DeleteOutcome,
  type RecipeForgetter,
} from './delete-recipe';
export { ForgetRecipe } from './forget-recipe';
export {
  LoadCollection,
  type Collection,
  type CollectionPlatform,
  type DriveStatus,
} from './load-collection';
export {
  LoadRecipe,
  type RecipeIndexer,
  type RecipePageData,
  type RecipePlatform,
} from './load-recipe';
export {
  MutateRecipe,
  type Edit,
  type MutateOutcome,
  type RecipeWriter,
} from './mutate-recipe';
export { PrepareImport } from './prepare-import';
export { PruneEmbeddings } from './prune-embeddings';
export { PruneOrphanEmbeddings } from './prune-orphan-embeddings';
export {
  ReadAppPage,
  ReadRecipePage,
  type AppPageRows,
  type RecipePageRows,
} from './read-recipe-page';
export { SaveRecipe, type SaveRecipeOptions } from './save-recipe';
export { StoreEmbedding, type EmbeddingInput } from './store-embedding';
export { SyncDrive, type OrphanPruner } from './sync-drive';
