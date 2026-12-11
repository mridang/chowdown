/**
 * @packageDocumentation
 *
 * The recipes the app has cached for each person and the imports they have
 * started. The recipe files in Drive are the source of truth; this is the read
 * cache that makes lists instant, plus the drafts an import produces.
 */

import type { ImportRepository, RecipeRepository } from './repository';

/** The cached recipes and the imports of the people who use the app. */
export class RecipeService {
  /**
   * @param recipes - the recipes and photo-address tables
   * @param imports - the recipe imports table
   */
  constructor(
    readonly recipes: RecipeRepository,
    readonly imports: ImportRepository,
  ) {}
}
