/**
 * @packageDocumentation
 *
 * The "recipes similar to this one" API as a controller over the `core/api`
 * framework. Read straight from the D1 cache (precomputed from embeddings). The
 * route file only mounts it.
 */

import { ApiController, page, problems } from '@/domain/http/api';
import { liveUid } from '@/domain/api/auth';
import { getRecipePageRows } from '@/domain/db/recipe-page';
import { parseSimilar } from '@/domain/recipe/similar';
import { getDatabase } from '@/domain/db/client';

/**
 * `GET /api/recipes/:id/similar`: the recipes closest in meaning to this one,
 * as `{ id, title }` entries. 200 with a page (empty if not computed yet), 404
 * for a recipe the user does not have, 401 when nobody is signed in.
 */
export const recipeSimilar = new ApiController<{
  readonly uid: number;
  readonly id: string;
}>({
  context: async (request, route) => {
    const uid = await liveUid(request);
    const params = await route.params;
    return { uid, id: params?.['id'] ?? '' };
  },
}).on({
  method: 'GET',
  handle: async (_input, { uid, id }) => {
    const rows = await getRecipePageRows(getDatabase(), uid, id);
    if (!rows.recipe) {
      throw problems.notFound('recipe');
    }
    return parseSimilar(rows.similarJson).map((s) => ({
      id: s.id,
      title: s.title,
    }));
  },
  encode: (items) =>
    page(items, undefined, { 'Cache-Control': 'private, no-cache' }),
});
