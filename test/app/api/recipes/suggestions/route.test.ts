import { beforeEach, describe, expect, it } from '@jest/globals';

import { DriveNotConnectedError } from '@/domain/pure/drive/access';
import { problems } from '@/domain/pure/http/api';
import { GET as serve } from '@/app/api/recipes/suggestions/route';
import type { DriveFile } from '@/domain/pure/drive/api';
import type { EmbeddingRow } from '@/domain/modules/search';

const AI_ERROR = /AiError|99/u;

/** What the fakes record and what they are told to fail with. */
interface World {
  signedIn: boolean;
  tokenError: Error | null;
  queryError: Error | null;
  /** The folder and token each Drive listing was asked for. */
  listed: [string, string][];
  /** The wish each embedding was asked for. */
  queries: string[];
}

const world: World = {
  signedIn: true,
  tokenError: null,
  queryError: null,
  listed: [],
  queries: [],
};

const USER = {
  id: 7,
  refresh_token_enc: 'sealed',
  recipes_folder_id: 'folder-1',
};

const FILES: readonly DriveFile[] = [
  { id: 'f1', name: 'Lemon chicken.cook' },
  { id: 'f2', name: 'Pea soup.cook' },
];

/** The stored embeddings: Lemon chicken points along the wish, Pea soup away from it. */
const ROWS: readonly EmbeddingRow[] = [
  {
    user_id: 7,
    drive_file_id: 'f1',
    title: 'Lemon chicken',
    modified_time: null,
    vector: '[1,0]',
    similar: null,
  },
  {
    user_id: 7,
    drive_file_id: 'f2',
    title: 'Pea soup',
    modified_time: null,
    vector: '[0,1]',
    similar: null,
  },
];

/** The ports the route is given in place of the app's own. */
const ports = {
  requireUser: async () =>
    world.signedIn
      ? { ok: true as const, value: USER }
      : { ok: false as const, response: problems.unauthorized() },
  services: () => ({
    budget: { spend: async () => undefined },
    drive: {
      accessTokenFor: async () => {
        if (world.tokenError) {
          throw world.tokenError;
        }
        return 'token';
      },
      recipesFolderFor: async () => 'folder-1',
      listRecipeFiles: async (folder: string, token: string) => {
        world.listed.push([folder, token]);
        return FILES;
      },
    },
    search: {
      ensureEmbeddings: async () => ROWS,
      embedQuery: async (text: string) => {
        if (world.queryError) {
          throw world.queryError;
        }
        world.queries.push(text);
        return [1, 0];
      },
    },
  }),
};

/** The route with the fakes in place of the app's own ports. */
const GET = async (request: Request) => serve(request, undefined, ports);

beforeEach(() => {
  world.signedIn = true;
  world.tokenError = null;
  world.queryError = null;
  world.listed = [];
  world.queries = [];
});

const ask = async (query: string) =>
  GET(new Request(`https://chowdown.test/api/recipes/suggestions?${query}`));

describe('GET /api/recipes/suggestions', () => {
  it('answers 401 when nobody is signed in, touching nothing', async () => {
    world.signedIn = false;
    const res = await ask('q=soup');
    expect(res.status).toBe(401);
    expect(world.listed).toEqual([]);
    expect(world.queries).toEqual([]);
  });

  it.each([
    ['q is required', ''],
    ['q is blank', 'q=%20%20'],
  ])('answers 400 when %s', async (_name, query) => {
    const res = await ask(query);
    expect(res.status).toBe(400);
    expect(world.queries).toEqual([]);
  });

  it('answers 400 to a wish over 300 characters, before the model sees it', async () => {
    const res = await ask(`q=${'x'.repeat(301)}`);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      detail: 'q must be at most 300 characters.',
    });
    expect(world.listed).toEqual([]);
    expect(world.queries).toEqual([]);
  });

  it('accepts a wish of exactly 300 characters', async () => {
    const res = await ask(`q=${'x'.repeat(300)}`);
    expect(res.status).toBe(200);
  });

  it.each(['limit=0', 'limit=101', 'limit=x'])(
    'answers 400 to %s',
    async (limit) => {
      const res = await ask(`q=soup&${limit}`);
      expect(res.status).toBe(400);
      expect(world.queries).toEqual([]);
    },
  );

  it('ranks the recipes by the wish and answers with ids and titles', async () => {
    const res = await ask('q=something%20light%20with%20chicken');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-cache');
    expect(await res.json()).toMatchObject({
      items: [
        { id: 'f1', title: 'Lemon chicken' },
        { id: 'f2', title: 'Pea soup' },
      ],
    });
    expect(world.queries).toEqual(['something light with chicken']);
    expect(world.listed).toEqual([['folder-1', 'token']]);
  });

  it('gives no more suggestions than the limit asked for', async () => {
    const res = await ask('q=soup&limit=1');
    expect(await res.json()).toMatchObject({
      items: [{ id: 'f1', title: 'Lemon chicken' }],
    });
  });

  it('answers 409 when Drive is not connected', async () => {
    world.tokenError = new DriveNotConnectedError();
    const res = await ask('q=soup');
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      type: '/problems/drive-not-connected',
    });
  });

  it('answers 502 when Drive or the model fails, without their words', async () => {
    world.queryError = new Error('AiError: 3040 for account 99');
    const res = await ask('q=soup');
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toMatch(AI_ERROR);
  });
});
