/**
 * @packageDocumentation
 *
 * Recipes: the per-person cache of the `.cook` recipe files, the photo
 * addresses each recipe lists, and the drafts an import produces. Drive stays
 * the source of truth for the files themselves. {@link RecipeService} keeps the
 * cache current and exposes the two repositories as `recipes` and `imports`;
 * the code that reads, converts and tags recipe text is stateless and lives in
 * `@/domain/pure/recipe-import` and `@/domain/pure/recipe`.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * const recipes = services().recipes;
 * const recipe = await recipes.recipes.findByFileId(userId, fileId);
 * const mine = await recipes.hasCover(userId, photoUrl);
 * ```
 */

export { RecipeService } from './service';
export { ImportRepository, RecipeRepository } from './repository';
export { IMPORT_RETENTION_DAYS, MAX_IMPORTS_PER_USER } from './model';
export type {
  ImportItem,
  NewRecipe,
  Recipe,
  RecipeFile,
  RecipeImport,
  RecipeImportListing,
  SyncRecipeRow,
  UnembeddedRecipe,
} from './model';
export type { RecipeFiles } from './ports';
