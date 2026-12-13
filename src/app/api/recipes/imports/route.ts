/**
 * Recipe imports — turning pasted links and text into recipe drafts.
 *
 *   POST /api/recipes/imports   { input }  → 201 with the import and its drafts
 *   GET  /api/recipes/imports               list the user's imports, newest first.
 *
 * Each link is fetched server-side and converted to Cooklang by our own
 * converter. Nothing becomes a recipe until the client posts a draft to
 * `/api/recipes`. A link that can't be fetched shows up as a `FAILED` item
 * rather than failing the whole import. One import holds at most ten links and
 * pasted recipes: each one costs a fetch and model calls.
 *
 * The behaviour lives in the controller built by `importsController`; the
 * exported handlers only mount it with the production ports.
 */

import { requestCookieResolver, requireLiveUid } from '@/app/_api/auth';
import { budgetRefusal } from '@/app/_api/daily-budget';
import {
  ApiController,
  created,
  decodeCursor,
  page,
  parseLimit,
  problems,
  readJson,
  sliceAfter,
} from '@/domain/pure/http/api';
import { compareNewestFirst } from '@/app/_api/newest-first';
import {
  importPosition,
  importSummary,
  MAX_IMPORT_BODY_BYTES,
  parseImportInput,
} from '@/app/_api/recipe-import-resource';
import {
  MAX_IMPORT_UNITS,
  planImport,
} from '@/domain/pure/recipe-import/import-blob';
import { services } from '@/domain/services';
import { DAILY_BUDGETS } from '@/domain/modules/budget';
import type { ImportUnit } from '@/domain/pure/recipe-import/import-blob';
import type { CurrentUserResolver } from '@/app/_api/auth';
import type { ImportItem } from '@/domain/modules/recipes/model';

export const dynamic = 'force-dynamic';

/** The signed-in caller's id and the request. */
interface UidContext {
  readonly request: Request;
  readonly uid: number;
}

/** What the imports collection reads from outside its own code. */
interface ImportsPorts {
  /** Who is calling. */
  readonly resolver: CurrentUserResolver;
  /** Turns the planned units of an import into drafts. */
  readonly prepare: (
    units: readonly ImportUnit[],
  ) => Promise<readonly ImportItem[]>;
}

/** The ports the collection reads in production. */
const productionPorts: ImportsPorts = {
  resolver: requestCookieResolver,
  prepare: async (units) => services().workflows.prepareImport.run(units),
};

/**
 * The recipe-imports collection controller, with the given ports.
 *
 * `POST /api/recipes/imports`: read the links and recipe text in `{ input }`
 * and make drafts of them. Answers 201 with the import and its `Location`, or
 * 400 for a missing or oversized `input`, when nothing in it looks like a link
 * or a recipe, or when it holds more than ten of them; 413 for a request body
 * over 1 MiB; 429 once the person has used the day's import allowance; 415 for
 * a body that is not JSON. Needs a signed-in user: 401 without a session.
 *
 * `GET /api/recipes/imports`: the user's imports, newest first, as summaries
 * (no drafts). Answers 200 with a page, 400 for a bad `limit` or `cursor`, 401
 * when nobody is signed in.
 */
function importsController(ports: ImportsPorts): ApiController<UidContext> {
  return new ApiController<UidContext>({
    context: async (request) => {
      const auth = await requireLiveUid(request, ports.resolver);
      if (!auth.ok) {
        throw auth.response;
      }
      return { request, uid: auth.value };
    },
  })
    .on({
      method: 'POST',
      handle: async (_input, { request, uid }) => {
        const body = await readJson(request, [], MAX_IMPORT_BODY_BYTES);
        if (!body.ok) {
          return body.response;
        }
        const input = parseImportInput(body.value);
        if (!input.ok) {
          return problems.badRequest('The import is not valid.', input.errors);
        }

        const units = planImport(input.input);
        if (units.length === 0) {
          return problems.badRequest(
            'No links or recipe text found in what you pasted.',
          );
        }
        if (units.length > MAX_IMPORT_UNITS) {
          return problems.badRequest(
            `That is ${units.length} links and recipes; one import takes at most ${MAX_IMPORT_UNITS}. Split it into smaller imports.`,
            [`input: at most ${MAX_IMPORT_UNITS} links or recipes per import.`],
          );
        }

        const spent = await budgetRefusal(
          DAILY_BUDGETS.import,
          uid,
          'recipe import',
        );
        if (spent) {
          return spent;
        }
        const items = await ports.prepare(units);
        const record = await services().recipes.imports.create(uid, items);
        return created(record, `/api/recipes/imports/${record.id}`);
      },
      encode: (result) => result,
    })
    .on({
      method: 'GET',
      handle: async (_input, { request, uid }) => {
        const query = new URL(request.url).searchParams;
        const limit = parseLimit(query.get('limit'));
        if (typeof limit !== 'number') {
          return limit;
        }
        const cursor = query.get('cursor');
        const after = cursor ? decodeCursor(cursor) : undefined;
        if (cursor && !after) {
          return problems.badRequest('The cursor is not valid.');
        }

        const all = await services().recipes.imports.summaries(uid);
        const slice = sliceAfter(
          all,
          importPosition,
          compareNewestFirst,
          after,
          limit,
        );
        return page(
          slice.items.map((item) => importSummary(item)),
          slice.next,
          {
            'Cache-Control': 'private, no-cache',
          },
        );
      },
      encode: (result) => result,
    });
}

/**
 * `POST /api/recipes/imports`: see {@link importsController}. The optional third
 * argument swaps the ports, for tests; production passes none.
 */
export async function POST(
  request: Request,
  _context?: unknown,
  ports: ImportsPorts = productionPorts,
): Promise<Response> {
  return importsController(ports).handlers().POST(request);
}

/**
 * `GET /api/recipes/imports`: see {@link importsController}. The optional third
 * argument swaps the ports, for tests; production passes none.
 */
export async function GET(
  request: Request,
  _context?: unknown,
  ports: ImportsPorts = productionPorts,
): Promise<Response> {
  return importsController(ports).handlers().GET(request);
}
