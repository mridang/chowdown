/**
 * @packageDocumentation
 *
 * The recipe list response shared by `/api/recipes` and the user's favourites:
 * parse the query (`limit`, `sort`, `cursor` and the filters), filter and sort
 * the cached recipes, and return one page.
 */

import { getAppPageRows } from '@/domain/db/recipe-page';
import { sourceDomainOf } from '@/domain/cooklang';
import { getDatabase } from '@/domain/db/client';
import {
  decodeCursor,
  page,
  parseLimit,
  problems,
  sliceAfter,
} from '@/domain/http/api';
import {
  comparePositions,
  filterRecipes,
  parseSort,
  positionOf,
  sortRecipes,
} from '@/domain/api/recipe-query';
import { recipeSummary } from '@/domain/api/recipe-resource';
import type { ApiResponse } from '@/domain/http/api';
import type { QueryableRecipe } from '@/domain/api/recipe-query';
import type { RecipeSummary } from '@/domain/api/recipe-resource';

/**
 * The query with each forced parameter set to its forced value, replacing
 * whatever the client sent for it.
 */
function withForced(
  query: URLSearchParams,
  forced: Readonly<Record<string, string>>,
): URLSearchParams {
  return new URLSearchParams([
    ...[...query].filter(([key]) => !Object.hasOwn(forced, key)),
    ...Object.entries(forced),
  ]);
}

/**
 * One page of the user's recipes. `forced` adds filters the caller always wants
 * (the favourites collection forces `favourite=true`).
 */
export async function listRecipes(
  request: Request,
  userId: number,
  forced: Readonly<Record<string, string>> = {},
): Promise<ApiResponse<unknown> | Response> {
  const query = withForced(new URL(request.url).searchParams, forced);
  if (query.has('favourite') && !('favourite' in forced)) {
    return problems.badRequest(
      'favourite is not a filter of this list. Favourites are listed at /api/users/self/favourites.',
    );
  }
  const limit = parseLimit(query.get('limit'));
  if (typeof limit !== 'number') {
    return limit;
  }
  const order = parseSort(query.get('sort'));
  if (!order) {
    return problems.badRequest(
      'sort must be title or modified_at, optionally prefixed with + or -.',
    );
  }
  const cursorParameter = query.get('cursor');
  const after = cursorParameter ? decodeCursor(cursorParameter) : undefined;
  if (cursorParameter && !after) {
    return problems.badRequest('The cursor is not valid.');
  }

  const { recipes, favouriteIds } = await getAppPageRows(getDatabase(), userId);
  const hearted = new Set(favouriteIds);
  const rows: readonly (QueryableRecipe & {
    readonly summary: RecipeSummary;
  })[] = recipes.map((row) => {
    const summary = recipeSummary(row, hearted.has(row.drive_file_id));
    return {
      id: summary.id,
      title: summary.title,
      modified_at: summary.modified_at,
      display: summary.title,
      favourite: summary.favourite,
      domain: sourceDomainOf(row.source),
      tags: summary.tags,
      summary,
    };
  });

  const sorted = sortRecipes(filterRecipes(rows, query), order);
  const slice = sliceAfter(
    sorted,
    (r) => positionOf(r, order),
    comparePositions(order),
    after,
    limit,
  );
  return page(
    slice.items.map((r) => r.summary),
    slice.next,
    { 'Cache-Control': 'private, no-cache' },
  );
}
