/**
 * @packageDocumentation
 *
 * The "you might also like" cards of a recipe page: the stored similar list
 * lined up with the rows the page batch loaded.
 */

import { toCardRecipe } from '@/domain/pure/recipe/card-data';
import { parseSimilar } from '@/domain/pure/search/similar';
import type { CardRecipe } from '@/domain/pure/recipe/card-data';

/** How many "you might also like" recipes the page shows (one full row). */
export const ALSO_LIKE_COUNT = 4;

/** What the page batch reads about the similar recipes. */
export interface SimilarRows {
  /** The stored similar list as JSON text. */
  readonly similarJson: string | null;
  /** The cached rows of the recipes in that list (unordered). */
  readonly similarRecipes: readonly Parameters<typeof toCardRecipe>[0][];
  /** Which of those similar recipes the user has hearted. */
  readonly similarFavouriteIds: readonly string[];
}

/**
 * Turn the batch's similar-recipe rows into cards, in the stored order.
 *
 * The similar list is stored best first. The batch returns its rows in any
 * order, so they are lined up with the list. Ids in the list that have no row
 * (a recipe deleted since) are skipped, and at most `limit` cards come back.
 *
 * @param rows - The similar list and the rows the page batch loaded for it.
 * @param limit - The most cards to return.
 * @returns The cards, best match first.
 */
export function similarCards(
  rows: Readonly<SimilarRows>,
  limit: number = ALSO_LIKE_COUNT,
): readonly CardRecipe[] {
  const similarById = new Map(
    rows.similarRecipes.map((row) => [row.drive_file_id, row]),
  );
  const hearted = new Set(rows.similarFavouriteIds);
  return parseSimilar(rows.similarJson)
    .flatMap((s) => {
      const row = similarById.get(s.id);
      return row ? [toCardRecipe(row, hearted.has(s.id))] : [];
    })
    .slice(0, limit);
}
