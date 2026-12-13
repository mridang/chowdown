/**
 * Recipe suggestions for a free-text wish — the "what do you feel like?" box.
 * The recipes are ranked by how close their meaning is to the text (Workers AI
 * embeddings against the cached recipe embeddings), best first.
 *
 *   GET /api/recipes/suggestions?q=something light with chicken&limit=8.
 *
 * No page of the app calls this endpoint today: it is part of the documented
 * API for other clients. It is also the most expensive read there is (it can
 * fetch and embed every recipe file in Drive, then embeds `q`), so `q` is
 * capped and the route is the first candidate for a per-user rate limit.
 *
 * The behaviour lives in the controller built by `suggestionsController`; the
 * exported handler only mounts it with the production ports.
 */

import { requireUser } from '@/app/_api/auth';
import { driveFailure } from '@/app/_api/drive-failure';
import {
  ApiController,
  page,
  parseLimit,
  problems,
} from '@/domain/pure/http/api';
import { budgetRefusal } from '@/app/_api/daily-budget';
import { recipeDisplayName } from '@/domain/pure/cooklang';
import { topSimilar } from '@/domain/pure/search/similar';
import { services } from '@/domain/services';
import { DAILY_BUDGETS } from '@/domain/modules/budget';
import type { BudgetService } from '@/domain/modules/budget';
import type { DriveService, DriveUser } from '@/domain/modules/drive';
import type { SearchService } from '@/domain/modules/search';

export const dynamic = 'force-dynamic';

/** How many suggestions to give when the client does not say. */
const DEFAULT_SUGGESTIONS = 8;

/**
 * The longest wish accepted, in characters. It goes straight to the embedding
 * model; a sentence or two is all a wish ever needs.
 */
const MAX_QUERY_LENGTH = 300;

/** The signed-in caller and the request. */
interface UserContext {
  readonly request: Request;
  readonly user: Readonly<DriveUser>;
}

/** The parts of the composition root the suggestions read. */
interface SuggestionServices {
  readonly budget: Pick<BudgetService, 'spend'>;
  readonly drive: Pick<
    DriveService,
    'accessTokenFor' | 'listRecipeFiles' | 'recipesFolderFor'
  >;
  readonly search: Pick<SearchService, 'embedQuery' | 'ensureEmbeddings'>;
}

/** What the route reads from outside its own code: who is calling, and the services. */
interface SuggestionsPorts {
  readonly requireUser: (
    request: Request,
  ) => Promise<
    | { readonly ok: true; readonly value: Readonly<DriveUser> }
    | { readonly ok: false; readonly response: Response }
  >;
  readonly services: () => SuggestionServices;
}

/** The ports the route reads in production. */
const productionPorts: SuggestionsPorts = { requireUser, services };

/**
 * The suggestions controller, with the given ports.
 *
 * `GET /api/recipes/suggestions?q=…&limit=…`: the user's recipes closest in
 * meaning to the text in `q`, best first, as `{ id, title }` entries. Answers
 * 200 with a page, 400 for a missing or over-long (300 characters) `q` or a bad
 * `limit`. Needs a signed-in user: 401, and 502 or 409 when Drive or the model
 * is unavailable.
 */
function suggestionsController(
  ports: SuggestionsPorts,
): ApiController<UserContext> {
  return new ApiController<UserContext>({
    context: async (request) => {
      const auth = await ports.requireUser(request);
      if (!auth.ok) {
        throw auth.response;
      }
      return { request, user: auth.value };
    },
  }).on({
    method: 'GET',
    handle: async (_input, { request, user }) => {
      const query = new URL(request.url).searchParams;
      const q = query.get('q')?.trim();
      if (!q) {
        return problems.badRequest('q is required.');
      }
      if (q.length > MAX_QUERY_LENGTH) {
        return problems.badRequest(
          `q must be at most ${MAX_QUERY_LENGTH} characters.`,
        );
      }
      const limit = parseLimit(query.get('limit'), DEFAULT_SUGGESTIONS);
      if (typeof limit !== 'number') {
        return limit;
      }
      const { budget, drive, search } = ports.services();
      const spent = await budgetRefusal(
        DAILY_BUDGETS.suggest,
        user.id,
        'search',
        budget,
      );
      if (spent) {
        return spent;
      }

      try {
        const token = await drive.accessTokenFor(user);
        const files = await drive.listRecipeFiles(
          await drive.recipesFolderFor(user, token),
          token,
        );
        const rows = await search.ensureEmbeddings(user.id, files, token);
        const matched = topSimilar(
          rows,
          await search.embedQuery(q),
          files,
          limit,
        );
        return page(
          matched.map((f) => ({ id: f.id, title: recipeDisplayName(f.name) })),
          undefined,
          { 'Cache-Control': 'private, no-cache' },
        );
      } catch (error) {
        return driveFailure(error, 'Suggestions are unavailable right now.');
      }
    },
    encode: (result) => result,
  });
}

/**
 * `GET /api/recipes/suggestions`: see {@link suggestionsController}. The
 * optional third argument swaps the ports, for tests; production passes none.
 */
export async function GET(
  request: Request,
  _context?: unknown,
  ports: SuggestionsPorts = productionPorts,
): Promise<Response> {
  return suggestionsController(ports).handlers().GET(request);
}
