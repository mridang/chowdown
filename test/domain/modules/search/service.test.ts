import { describe, expect, it } from '@jest/globals';

import { EmbeddingRepository, SearchService } from '@/domain/modules/search';
import { parseSimilar } from '@/domain/pure/search/similar';
import { PruneEmbeddings } from '@/domain/workflows/prune-embeddings';
import { StoreEmbedding } from '@/domain/workflows/store-embedding';
import { fakeEnv } from '../../../fixtures/env';
import { withRecipes } from '../../../fixtures/db/embedded-recipes';
import type { UnembeddedRecipe } from '@/domain/modules/search';

const SOURCE = '>> title: New\n\nCook @onion{1}.\n';

/** A search service over a real database, with Drive and the model faked. */
function world(
  options: Readonly<{
    recipes?: readonly string[];
    missing?: readonly UnembeddedRecipe[];
    vector?: readonly number[];
    modelFails?: boolean;
  }> = {},
) {
  const made = withRecipes(...(options.recipes ?? []));
  const reads: string[] = [];
  const embedded: string[] = [];
  const background: Promise<unknown>[] = [];
  const service = new SearchService(
    new EmbeddingRepository(made.db),
    {
      store: async (row) => new StoreEmbedding(made.db).run(row),
      prune: async (userId, keep) =>
        new PruneEmbeddings(made.db).run(userId, keep),
    },
    {
      read: async (fileId, token) => {
        reads.push(`${fileId}:${token}`);
        return SOURCE;
      },
    },
    {
      list: async (_userId, limit) => (options.missing ?? []).slice(0, limit),
    },
    {
      env: () =>
        fakeEnv({
          AI: {
            run: async (_model: string, input: { text: string[] }) => {
              embedded.push(input.text[0] ?? '');
              if (options.modelFails) {
                throw new Error('model down');
              }
              return { data: [options.vector ?? [0.25, 0.75]] };
            },
          },
        }),
      background: (work) => {
        background.push(work);
      },
    },
  );
  return { ...made, service, reads, embedded, background };
}

/** The stored embedding rows, by Drive file id. */
const stored = (made: ReturnType<typeof world>) =>
  made.raw.prepare('SELECT * FROM embeddings ORDER BY drive_file_id').all();

const insertEmbedding = (
  made: ReturnType<typeof world>,
  id: string,
  vector: string,
  modified: string | null,
) =>
  made.raw
    .prepare(
      'INSERT INTO embeddings (user_id, drive_file_id, title, modified_time, vector) VALUES (1, ?, ?, ?, ?)',
    )
    .run(id, `Title ${id}`, modified, vector);

const similarOf = (made: ReturnType<typeof world>, id: string) =>
  parseSimilar(
    String(
      made.raw
        .prepare('SELECT similar FROM embeddings WHERE drive_file_id = ?')
        .get(id)?.['similar'],
    ),
  ).map((r) => r.id);

const library = (made: ReturnType<typeof world>) => {
  insertEmbedding(made, 'a', '[1,0]', null);
  insertEmbedding(made, 'b', '[0.9,0.1]', null);
  insertEmbedding(made, 'c', '[0,1]', null);
  insertEmbedding(made, 'd', '[0.1,0.9]', null);
};

describe('SearchService.refreshSimilarLists', () => {
  it('fills in every list for a library that has none', async () => {
    const made = world();
    library(made);
    await made.service.refreshSimilarLists(1);
    expect(similarOf(made, 'a')).toEqual(['b', 'd', 'c']);
  });

  it('after one recipe is added, stores its list and puts it in the lists it belongs in', async () => {
    const made = world();
    library(made);
    await made.service.refreshSimilarLists(1);
    insertEmbedding(made, 'e', '[0.95,0.05]', null);
    await made.service.refreshSimilarLists(1, ['e']);
    expect(similarOf(made, 'e')).toEqual(['a', 'b', 'd', 'c']);
    expect(similarOf(made, 'a')).toEqual(['e', 'b', 'd', 'c']);
  });

  it('does not write rows whose list came out the same', async () => {
    const made = world();
    library(made);
    await made.service.refreshSimilarLists(1);
    const before = stored(made);
    await made.service.refreshSimilarLists(1, ['a']);
    expect(stored(made)).toEqual(before);
  });
});

describe('SearchService.embedRecipe', () => {
  it('stores the vector under the recipe and stamps it embedded', async () => {
    const made = world({ recipes: ['f1'], vector: [0.5, 0.25] });
    await made.service.embedRecipe(
      1,
      'f1',
      'Curry [uncurated].cook',
      '>> title: Curry\n',
      'mt',
    );
    expect(stored(made)).toEqual([
      expect.objectContaining({
        drive_file_id: 'f1',
        title: 'Curry',
        modified_time: 'mt',
        vector: '[0.5,0.25]',
      }),
    ]);
    expect(
      made.raw.prepare('SELECT embedded_at FROM recipes').get()?.[
        'embedded_at'
      ],
    ).not.toBeNull();
  });

  it('leaves the modified time empty when none is known', async () => {
    const made = world({ recipes: ['f1'] });
    await made.service.embedRecipe(1, 'f1', 'A.cook', 'x');
    expect(stored(made)).toEqual([
      expect.objectContaining({ modified_time: null }),
    ]);
  });

  it('stores nothing when embedding fails', async () => {
    const made = world({ recipes: ['f1'], modelFails: true });
    await expect(
      made.service.embedRecipe(1, 'f1', 'A.cook', 'x'),
    ).rejects.toThrow('model down');
    expect(stored(made)).toEqual([]);
  });
});

describe('SearchService.embedInBackground', () => {
  it('hands the embedding to the platform instead of waiting for it', async () => {
    const made = world({ recipes: ['f1'] });
    made.service.embedInBackground(1, 'f1', 'A.cook', 'x');
    expect(stored(made)).toEqual([]);
    await Promise.all(made.background);
    expect(stored(made)).toHaveLength(1);
  });
});

describe('SearchService.backfill', () => {
  const recipe = (id: string): UnembeddedRecipe => ({
    drive_file_id: id,
    name: `${id}.cook`,
    source: `>> title: ${id}\n\nCook @onion{1}.\n`,
    modified_time: 'm',
  });

  it('embeds the recipes that have no vector yet', async () => {
    const made = world({
      recipes: ['a', 'c'],
      missing: [recipe('a'), recipe('c')],
    });
    expect(await made.service.backfill(1, 20)).toBe(2);
    expect(stored(made).map((r) => r['drive_file_id'])).toEqual(['a', 'c']);
  });

  it('embeds no more than the limit', async () => {
    const made = world({
      recipes: ['a', 'b', 'c'],
      missing: [recipe('a'), recipe('b'), recipe('c')],
    });
    expect(await made.service.backfill(1, 2)).toBe(2);
    expect(stored(made)).toHaveLength(2);
  });

  it('does nothing when all are embedded', async () => {
    const made = world();
    expect(await made.service.backfill(1, 20)).toBe(0);
    expect(made.embedded).toEqual([]);
  });
});

describe('SearchService.ensureEmbeddings', () => {
  it('embeds a file that has no cached vector', async () => {
    const made = world({ recipes: ['n'], vector: [0.25, 0.75] });
    const rows = await made.service.ensureEmbeddings(
      1,
      [{ id: 'n', name: 'New.cook', modifiedTime: 'm2' }],
      'tok',
    );
    expect(made.reads).toEqual(['n:tok']);
    expect(rows).toEqual([
      expect.objectContaining({
        drive_file_id: 'n',
        title: 'New',
        modified_time: 'm2',
        vector: '[0.25,0.75]',
      }),
    ]);
  });

  it('leaves a current vector alone', async () => {
    const made = world({ recipes: ['a'] });
    insertEmbedding(made, 'a', '[1,0]', 'm1');
    await made.service.ensureEmbeddings(
      1,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'm1' }],
      'tok',
    );
    expect(made.reads).toEqual([]);
    expect(made.embedded).toEqual([]);
  });

  it('adopts the Drive timestamp for a vector made at write time, without re-embedding', async () => {
    const made = world({ recipes: ['a'] });
    insertEmbedding(made, 'a', '[1,0]', null);
    await made.service.ensureEmbeddings(
      1,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'm9' }],
      'tok',
    );
    expect(made.embedded).toEqual([]);
    expect(stored(made)).toEqual([
      expect.objectContaining({
        drive_file_id: 'a',
        title: 'Title a',
        modified_time: 'm9',
        vector: '[1,0]',
      }),
    ]);
  });

  it('re-embeds a file Drive says has changed', async () => {
    const made = world({ recipes: ['a'] });
    insertEmbedding(made, 'a', '[1,0]', 'old');
    await made.service.ensureEmbeddings(
      1,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'new' }],
      'tok',
    );
    expect(made.embedded).toHaveLength(1);
    expect(stored(made)).toEqual([
      expect.objectContaining({ drive_file_id: 'a', modified_time: 'new' }),
    ]);
  });

  it('drops the embeddings of a recipe that has left the folder', async () => {
    const made = world({ recipes: ['a', 'gone'] });
    insertEmbedding(made, 'a', '[1,0]', 'm1');
    insertEmbedding(made, 'gone', '[0,1]', 'm1');
    const rows = await made.service.ensureEmbeddings(
      1,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'm1' }],
      'tok',
    );
    expect(rows.map((r) => r.drive_file_id)).toEqual(['a']);
  });

  it('returns the rows as they stand after the update', async () => {
    const made = world();
    expect(await made.service.ensureEmbeddings(1, [], 'tok')).toEqual([]);
  });
});

describe('SearchService.embedQuery', () => {
  it('turns a query into a vector', async () => {
    const made = world({ vector: [1, 2] });
    expect(await made.service.embedQuery('soup')).toEqual([1, 2]);
  });
});

describe('SearchService.list', () => {
  it('lists the cached embeddings of the person', async () => {
    const made = world();
    insertEmbedding(made, 'a', '[1]', null);
    expect(await made.service.list(1)).toHaveLength(1);
  });
});
