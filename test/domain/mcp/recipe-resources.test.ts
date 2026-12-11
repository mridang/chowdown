import { describe, expect, it, jest } from '@jest/globals';

import { DriveNotConnectedError } from '@/domain/modules/drive/access';
import { BackendFailureError, RpcError } from '@/domain/mcp/kit';
import {
  RECIPE_TEMPLATE,
  cachedRecipeLister,
  isRecipeUri,
  readRecipeResource,
  recipeResource,
  recipeUri,
} from '@/domain/mcp/recipe-resources';
import { sqliteDatabase } from '../../fixtures/db/sqlite-db';
import { APP_MIGRATIONS } from '../../fixtures/db/migrations';
import { aUser } from '../../fixtures/user';
import type { DriveContext } from '@/domain/mcp/tool-services';
import type { User } from '@/domain/modules/identity/users';

const collator = new Intl.Collator();

const GOOGLE_DRIVE_ISN = /Google Drive isn't connected/u;

const someone = aUser({ id: 1 });

// eslint-disable-next-line no-unassigned-vars -- never assigned on purpose: it stands for a key that is present with no value, and writing undefined inline is reported by sonarjs/no-undefined-assignment
let unsetSystem: DriveContext['system'];

/** A file operation these tests never reach. */
const unused = async (): Promise<never> => {
  throw new Error('not used');
};

/** A Drive holding two recipes, as the tools see it. */
function driveWith(): (user: Readonly<User>) => Promise<DriveContext> {
  const read = jest.fn(
    async (id: string) => `>> source: ${id}\nBoil @eggs{2}.`,
  );
  return async (): Promise<DriveContext> => ({
    user: someone,
    token: 't',
    system: unsetSystem,
    files: {
      create: unused,
      update: unused,
      index: unused,
      list: async () => [
        { id: 'abc123', name: 'Omelette.cook' },
        { id: 'def_456', name: 'Soup.cook' },
        { id: 'AbC_789', name: 'Mixed case.cook' },
        { id: 'Same1', name: 'Twin one.cook' },
        { id: 'sAME1', name: 'Twin two.cook' },
      ],
      read,
    },
  });
}

/** The error `readRecipeResource` was refused with. */
async function refusal(uri: string, open = driveWith()): Promise<RpcError> {
  try {
    await readRecipeResource(someone, uri, open);
  } catch (error) {
    if (error instanceof RpcError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected a refusal');
}

describe('isRecipeUri', () => {
  it('tells recipe addresses from view addresses', () => {
    expect(isRecipeUri('recipe:///abc')).toBe(true);
    expect(isRecipeUri('recipe://abc')).toBe(true);
    expect(isRecipeUri('ui://chowdown/recipe-card.html')).toBe(false);
  });
});

describe('RECIPE_TEMPLATE', () => {
  it('puts the id in the path, not in the case-insensitive host part of the address', () => {
    expect(RECIPE_TEMPLATE.uriTemplate).toBe('recipe:///{id}');
  });

  it('expands (RFC 6570, simple expansion) to the address recipeUri builds and the reader accepts', async () => {
    const expanded = RECIPE_TEMPLATE.uriTemplate.replace('{id}', 'AbC_789');
    expect(expanded).toBe(recipeUri('AbC_789'));
    expect(new URL(expanded).pathname).toBe('/AbC_789');
    const read = await readRecipeResource(someone, expanded, driveWith());
    expect(read.contents).toHaveLength(1);
  });
});

describe('recipeResource', () => {
  it('lists a recipe by its address and its plain name', () => {
    expect(
      recipeResource({ id: 'abc', name: 'Apple pie [uncurated].cook' }),
    ).toEqual({
      uri: 'recipe:///abc',
      name: 'Apple pie',
      mimeType: 'text/plain',
    });
  });

  it('flattens a name with a line break', () => {
    expect(recipeResource({ id: 'abc', name: 'a\nb.cook' })).toMatchObject({
      name: 'a b',
    });
  });
});

describe('readRecipeResource', () => {
  it("returns the recipe's source from the user's Drive", async () => {
    expect(
      await readRecipeResource(someone, 'recipe:///def_456', driveWith()),
    ).toEqual({
      contents: [
        {
          uri: 'recipe:///def_456',
          mimeType: 'text/plain',
          text: '>> source: def_456\nBoil @eggs{2}.',
        },
      ],
    });
  });

  it('reads an id that has capital letters, from the path of the address', async () => {
    expect(
      await readRecipeResource(someone, 'recipe:///AbC_789', driveWith()),
    ).toMatchObject({
      contents: [
        {
          uri: 'recipe:///AbC_789',
          text: '>> source: AbC_789\nBoil @eggs{2}.',
        },
      ],
    });
  });

  it('still reads the earlier form of the address, which has the id where a host name goes', async () => {
    expect(
      await readRecipeResource(someone, 'recipe://def_456', driveWith()),
    ).toMatchObject({ contents: [{ uri: 'recipe://def_456' }] });
  });

  it('finds the one recipe an id fits when a client lower-cased it on the way', async () => {
    expect(
      await readRecipeResource(someone, 'recipe://abc_789', driveWith()),
    ).toMatchObject({
      contents: [
        { uri: 'recipe://abc_789', text: '>> source: AbC_789\nBoil @eggs{2}.' },
      ],
    });
  });

  it('does not guess between two recipes whose ids differ only in case', async () => {
    const refused = await refusal('recipe:///SAME1');
    expect(refused.code).toBe(-32_602);
    expect(
      await readRecipeResource(someone, 'recipe:///sAME1', driveWith()),
    ).toMatchObject({
      contents: [{ text: '>> source: sAME1\nBoil @eggs{2}.' }],
    });
  });

  it('repeats only the start of an absurdly long address in the refusal', async () => {
    const error = await refusal(`recipe:///${'a'.repeat(5000)}!`);
    const data: unknown = error.data;
    expect(
      typeof data === 'object' && data !== null && 'uri' in data
        ? data.uri
        : undefined,
    ).toHaveLength(200);
  });

  it('refuses an id the user has no recipe for, with the address in the detail', async () => {
    const error = await refusal('recipe://zzz');
    expect(error.code).toBe(-32_602);
    expect(error.data).toEqual({ uri: 'recipe://zzz' });
  });

  it.each([
    'recipe://',
    'recipe:///',
    'recipe://a/b',
    'recipe:///a/b',
    'recipe://a b',
    'recipe:///a b',
    'recipe://../x',
    'recipe:///..%2fx',
    'recipe:////abc',
  ])(
    'refuses %s as not a recipe address, without opening Drive',
    async (uri) => {
      const open = jest.fn(driveWith());
      const refused = await refusal(uri, open);
      expect(refused.code).toBe(-32_602);
      expect(open).not.toHaveBeenCalled();
    },
  );

  it('says how to connect Drive when it is not connected', async () => {
    const error = await refusal('recipe:///abc123', async () => {
      throw new DriveNotConnectedError();
    });
    expect(error.code).toBe(-32_603);
    expect(error.message).toMatch(GOOGLE_DRIVE_ISN);
  });

  it('lets any other failure through for the server to log', async () => {
    const boom = new Error('boom');
    await expect(
      readRecipeResource(someone, 'recipe:///abc123', async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });
});

describe('cachedRecipeLister', () => {
  /** A real database with every migration applied and a few cached recipes. */
  function seeded() {
    const database = sqliteDatabase(...APP_MIGRATIONS);
    const now = '2026-01-01T00:00:00.000Z';
    database.raw.exec(
      `INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES
         (1, 'a', 'a@example.com', '${now}', '${now}'),
         (2, 'b', 'b@example.com', '${now}', '${now}')`,
    );
    const names = ['Soup', 'Apple pie', 'Naan', 'Curry', 'Bread'];
    for (const [index, name] of names.entries()) {
      database.raw.exec(
        `INSERT INTO recipes (user_id, drive_file_id, name, source, first_opened_at, last_opened_at)
         VALUES (1, 'id${index}', '${name}.cook', 'SOURCE OF ${name}', '${now}', '${now}')`,
      );
    }
    database.raw.exec(
      `INSERT INTO recipes (user_id, drive_file_id, name, source, first_opened_at, last_opened_at)
       VALUES (2, 'other', 'Someone else.cook', 'x', '${now}', '${now}')`,
    );
    return database;
  }

  it("lists one person's recipes in name order, and nobody else's", async () => {
    const list = cachedRecipeLister(() => seeded().db);
    expect(await list(someone, 0, 10)).toEqual([
      { id: 'id1', name: 'Apple pie.cook' },
      { id: 'id4', name: 'Bread.cook' },
      { id: 'id3', name: 'Curry.cook' },
      { id: 'id2', name: 'Naan.cook' },
      { id: 'id0', name: 'Soup.cook' },
    ]);
  });

  it('pages without gaps or repeats', async () => {
    const database = seeded();
    const list = cachedRecipeLister(() => database.db);
    const pages = await Promise.all([
      list(someone, 0, 2),
      list(someone, 2, 2),
      list(someone, 4, 2),
      list(someone, 6, 2),
    ]);
    expect(pages.map((page) => page.length)).toEqual([2, 2, 1, 0]);
    expect(pages.flat().map((entry) => entry.id)).toEqual([
      'id1',
      'id4',
      'id3',
      'id2',
      'id0',
    ]);
  });

  it('reads only the id and the name, never a recipe’s text', async () => {
    const list = cachedRecipeLister(() => seeded().db);
    const [first] = await list(someone, 0, 1);
    expect(
      Object.keys(first ?? {}).toSorted((a, b) => collator.compare(a, b)),
    ).toEqual(['id', 'name']);
  });

  it('turns a database failure into a named backend failure', async () => {
    const list = cachedRecipeLister(() => {
      throw new Error('D1 is down');
    });
    await expect(list(someone, 0, 1)).rejects.toBeInstanceOf(
      BackendFailureError,
    );
  });
});
