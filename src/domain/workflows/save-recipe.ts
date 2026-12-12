/**
 * @packageDocumentation
 *
 * Saving a recipe's text into the cache after it was written to Drive. The
 * recipes module refreshes the cached row (source and tags) and the search
 * module embeds the recipe in the background, so "find similar" stays current
 * without making the write, or the next page view, wait for the model.
 */

import type { RecipeService } from '@/domain/modules/recipes';
import type { SearchService } from '@/domain/modules/search';

/** What saving a recipe can be told. */
export interface SaveRecipeOptions {
  /** Whether to embed the recipe afterwards; a one-line metadata change need not. */
  readonly embed?: boolean;
}

/** Refreshes a recipe's cache row and, usually, its embedding. */
export class SaveRecipe {
  /**
   * @param recipes - the recipe cache
   * @param search - the embedding cache
   */
  constructor(
    private readonly recipes: Pick<RecipeService, 'cacheWrite'>,
    private readonly search: Pick<SearchService, 'embedInBackground'>,
  ) {}

  /**
   * Write (or refresh) one recipe's row after a write to Drive, then embed it
   * in the background.
   *
   * @param modifiedTime - Drive's timestamp for the file, null when unknown so
   * the next sync does one self-healing re-read
   */
  async run(
    userId: number,
    driveFileId: string,
    name: string,
    source: string,
    modifiedTime: string | null = null,
    options: Readonly<SaveRecipeOptions> = {},
  ): Promise<void> {
    await this.recipes.cacheWrite(
      userId,
      driveFileId,
      name,
      source,
      modifiedTime,
    );
    if (options.embed !== false) {
      this.search.embedInBackground(
        userId,
        driveFileId,
        name,
        source,
        modifiedTime,
      );
    }
  }
}
