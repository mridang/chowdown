/**
 * @packageDocumentation
 *
 * Recipes: the per-person cache of the `.cook` recipe files, the photo
 * addresses each recipe lists, the drafts an import produces, and the pure
 * code that reads, converts and tags recipe text. Drive stays the source of
 * truth for the files themselves.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * const recipe = await services().recipes.recipes.findByFileId(userId, fileId);
 * ```
 */

export { RecipeService } from './service';
export { ImportRepository, RecipeRepository } from './repository';
export { recipeImages, recipeImports, recipes } from './schema';
export { IMPORT_RETENTION_DAYS, MAX_IMPORTS_PER_USER } from './imports';
export { recipeDeleteStatements, staleRecipeIds } from './recipes';
export type {
  ImportItem,
  RecipeFile,
  RecipeImport,
  RecipeImportListing,
} from './model';
export type { RecipeFiles } from './ports';
export type { Recipe, SyncRecipeRow, UnembeddedRecipe } from './recipes';
