import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { z } from 'zod';

import {
  ImportRepository,
  RecipeRepository,
  RecipeService,
} from '@/domain/modules/recipes';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import type { SqliteDatabase } from '../../../fixtures/db/sqlite-db';

const SOURCE =
  '>> cuisine: Indian\n>> protein: Chicken\n\nCook @chicken thigh{500%g} with @onion{1}.\n';

const TAGS = {
  cuisine: ['Indian'],
  protein: ['chicken'],
  diet_type: ['Non-vegetarian'],
};

/** A recipes service over a real database and a fake Drive of `files`. */
function world(files: Readonly<Record<string, string>> = {}) {
  const made = sqliteDatabase(...APP_MIGRATIONS);
  made.raw.exec(
    "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (9, 's', 'a@b.c', 't', 't')",
  );
  const reads: string[] = [];
  const service = new RecipeService(
    new RecipeRepository(made.db),
    new ImportRepository(made.db),
    {
      read: async (id) => {
        reads.push(id);
        return files[id] ?? '';
      },
    },
  );
  return { ...made, service, reads };
}

const cache = (made: ReturnType<typeof world>) =>
  made.raw.prepare('SELECT * FROM recipes ORDER BY drive_file_id').all();

const cacheRow = (
  made: ReturnType<typeof world>,
  id: string,
  modified: string | null,
  tags: string | null,
) =>
  made.raw
    .prepare(
      "INSERT INTO recipes (user_id, drive_file_id, name, source, modified_time, tags, first_opened_at, last_opened_at) VALUES (9, ?, ?, '', ?, ?, 't', 't')",
    )
    .run(id, `${id}.cook`, modified, tags);

describe('RecipeService.cacheWrite', () => {
  it('stores the source with the title and the tags worked out from it', async () => {
    const made = world();
    await made.service.cacheWrite(9, 'f1', 'Curry.cook', SOURCE, 'mt');
    const [row] = cache(made);
    expect(row).toEqual(
      expect.objectContaining({
        drive_file_id: 'f1',
        name: 'Curry.cook',
        source: SOURCE,
        modified_time: 'mt',
      }),
    );
    expect(JSON.parse(z.string().parse(row?.['tags']))).toEqual(TAGS);
  });

  it('leaves the modified time empty when none is known', async () => {
    const made = world();
    await made.service.cacheWrite(9, 'f1', 'Curry.cook', SOURCE);
    expect(cache(made)[0]?.['modified_time']).toBeNull();
  });
});

describe('RecipeService.syncTags', () => {
  it('uses the cached rows it is handed instead of reading them again', async () => {
    const made = world({ a: SOURCE });
    const result = await made.service.syncTags(
      9,
      [{ id: 'a', name: 'Curry.cook', modifiedTime: 'm1' }],
      'tok',
      [
        {
          drive_file_id: 'a',
          modified_time: 'm1',
          tags: '{"cuisine":["indian"]}',
          last_opened_at: 't',
        },
      ],
    );
    expect(made.reads).toEqual([]);
    expect(result.get('a')).toEqual({ cuisine: ['indian'] });
    expect(cache(made)).toEqual([]);
  });

  it('dates a new recipe by when its Drive file was created', async () => {
    const made = world({ a: SOURCE });
    await made.service.syncTags(
      9,
      [
        {
          id: 'a',
          name: 'Curry.cook',
          modifiedTime: 'm1',
          createdTime: '2025-03-04T05:06:07.000Z',
        },
      ],
      'tok',
    );
    expect(cache(made)).toEqual([
      expect.objectContaining({ first_opened_at: '2025-03-04T05:06:07.000Z' }),
    ]);
  });

  it('reads and indexes a file the cache has never seen', async () => {
    const made = world({ a: SOURCE });
    const result = await made.service.syncTags(
      9,
      [{ id: 'a', name: 'Curry.cook', modifiedTime: 'm1' }],
      'tok',
    );
    expect(result.get('a')).toEqual(TAGS);
    expect(cache(made)).toEqual([
      expect.objectContaining({
        user_id: 9,
        drive_file_id: 'a',
        name: 'Curry.cook',
        modified_time: 'm1',
        source: SOURCE,
      }),
    ]);
  });

  it('serves an unchanged file from the cache without reading Drive', async () => {
    const made = world();
    cacheRow(made, 'a', 'm1', JSON.stringify({ cuisine: ['Thai'] }));
    const result = await made.service.syncTags(
      9,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'm1' }],
      'tok',
    );
    expect(result.get('a')).toEqual({ cuisine: ['Thai'] });
    expect(made.reads).toEqual([]);
  });

  it('re-reads a file Drive says has changed', async () => {
    const made = world({ a: SOURCE });
    cacheRow(made, 'a', 'old', JSON.stringify({ cuisine: ['Thai'] }));
    const result = await made.service.syncTags(
      9,
      [{ id: 'a', name: 'A.cook', modifiedTime: 'new' }],
      'tok',
    );
    expect(result.get('a')?.['cuisine']).toEqual(['Indian']);
    expect(made.reads).toEqual(['a']);
  });

  it.each([null, '{not json', '[1]', '{"cuisine":"Thai"}'])(
    're-reads a cached row whose tags are missing or broken (%j)',
    async (tags) => {
      const made = world({ a: SOURCE });
      cacheRow(made, 'a', 'm', tags);
      await made.service.syncTags(
        9,
        [{ id: 'a', name: 'A.cook', modifiedTime: 'm' }],
        'tok',
      );
      expect(made.reads).toEqual(['a']);
    },
  );

  it('treats a file with no Drive timestamp as matching a row with none', async () => {
    const made = world();
    cacheRow(made, 'a', null, JSON.stringify({ cuisine: ['Thai'] }));
    const result = await made.service.syncTags(
      9,
      [{ id: 'a', name: 'A.cook' }],
      'tok',
    );
    expect(result.get('a')).toEqual({ cuisine: ['Thai'] });
  });

  it('handles files one at a time and keeps their order', async () => {
    const made = world({ a: SOURCE, b: SOURCE });
    const result = await made.service.syncTags(
      9,
      [
        { id: 'b', name: 'B.cook' },
        { id: 'a', name: 'A.cook' },
      ],
      'tok',
    );
    expect([...result.keys()]).toEqual(['b', 'a']);
  });
});

describe('RecipeService.hasCover', () => {
  const PHOTO = 'https://photos.example.org/soup.jpg?w=440,400';
  const OTHER = 'https://photos.example.org/stew.jpg';

  let database: SqliteDatabase;

  /** Ask the recipes service whether `url` is a photo one of the person's recipes lists. */
  const cover = async (userId: number, url: string): Promise<boolean> =>
    new RecipeService(
      new RecipeRepository(database.db),
      new ImportRepository(database.db),
      { read: async () => '' },
    ).hasCover(userId, url);

  /** Store a recipe for a user. */
  function recipe(userId: number, fileId: string, source: string): void {
    database.raw
      .prepare(
        `INSERT INTO recipes (user_id, drive_file_id, name, source, first_opened_at, last_opened_at)
         VALUES (?, ?, ?, ?, 't', 't')`,
      )
      .run(userId, fileId, `${fileId}.cook`, source);
  }

  beforeEach(() => {
    database = sqliteDatabase(...APP_MIGRATIONS);
    for (const id of [1, 2]) {
      database.raw
        .prepare(
          "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (?, ?, ?, 't', 't')",
        )
        .run(id, `sub-${id}`, `user${id}@example.com`);
    }
  });

  describe('hasCover', () => {
    it('is true for a photo the person has listed as the cover', async () => {
      recipe(1, 'a', `>> title: Soup\n>> images: ${PHOTO} ${OTHER}\n\nBoil.`);
      expect(await cover(1, PHOTO)).toBe(true);
    });

    it('is true for a photo further down the list', async () => {
      recipe(1, 'a', `>> title: Soup\n>> images: ${OTHER} ${PHOTO}\n\nBoil.`);
      expect(await cover(1, PHOTO)).toBe(true);
    });

    it('is false for a photo nobody listed', async () => {
      recipe(1, 'a', `>> title: Soup\n>> images: ${OTHER}\n\nBoil.`);
      expect(await cover(1, PHOTO)).toBe(false);
    });

    it("is false for a photo only another person's recipe lists", async () => {
      recipe(2, 'a', `>> title: Soup\n>> images: ${PHOTO}\n\nBoil.`);
      expect(await cover(1, PHOTO)).toBe(false);
    });

    it('is false when the address only appears in the text, not in the image list', async () => {
      recipe(
        1,
        'a',
        `>> title: Soup\n>> source: ${PHOTO}\n\nSee ${PHOTO} for how it looks.`,
      );
      expect(await cover(1, PHOTO)).toBe(false);
    });

    it('is false for a longer address that merely contains the one asked for', async () => {
      recipe(1, 'a', `>> title: Soup\n>> images: ${PHOTO}&x=1\n\nBoil.`);
      expect(await cover(1, PHOTO)).toBe(false);
    });

    it('is false for a person with no recipes', async () => {
      expect(await cover(1, PHOTO)).toBe(false);
    });

    it('finds the right recipe among several that mention the address', async () => {
      recipe(1, 'a', `>> title: A\n\n${PHOTO}`);
      recipe(1, 'b', `>> title: B\n>> source: ${PHOTO}`);
      recipe(1, 'c', `>> title: C\n>> images: ${PHOTO}`);
      expect(await cover(1, PHOTO)).toBe(true);
    });

    it('treats characters that are special in patterns as plain text', async () => {
      const odd = 'https://a.com/100%_done[1].jpg';
      recipe(1, 'a', `>> title: A\n>> images: ${odd}`);
      expect(await cover(1, odd)).toBe(true);
      expect(await cover(1, 'https://a.com/100%')).toBe(false);
    });
  });

  describe('hasCover with the recipe_images index', () => {
    /** Every statement sent to the database while `work` runs. */
    async function sentWhile(work: () => Promise<void>): Promise<string[]> {
      const prepare = database.raw.prepare.bind(database.raw);
      const spy = jest
        .spyOn(database.raw, 'prepare')
        .mockImplementation((sql: string) => prepare(sql));
      await work();
      const sent = spy.mock.calls.map(([sql]) => sql);
      spy.mockRestore();
      return sent;
    }

    /** Cache a recipe the way a sync does, so it is indexed. */
    const save = async (userId: number, fileId: string, source: string) =>
      new RecipeRepository(database.db).upsert({
        user_id: userId,
        drive_file_id: fileId,
        name: `${fileId}.cook`,
        source,
      });

    it('answers from the index without reading any recipe text', async () => {
      await save(1, 'a', `>> images: ${PHOTO}\n`);
      const sent = await sentWhile(async () => {
        expect(await cover(1, PHOTO)).toBe(true);
      });
      expect(sent).toHaveLength(1);
      expect(sent[0]).toContain('recipe_images');
      expect(sent[0]).not.toContain('source');
    });

    it('refuses an address no indexed recipe lists with only the probe and an empty look for unindexed recipes', async () => {
      await save(1, 'a', `>> images: ${OTHER}\n`);
      const sent = await sentWhile(async () => {
        expect(await cover(1, PHOTO)).toBe(false);
      });
      expect(sent).toHaveLength(2);
    });

    it('indexes recipes written before the table existed, then answers from the index', async () => {
      recipe(1, 'old', `>> title: Soup\n>> images: ${PHOTO}\n`);
      expect(await cover(1, PHOTO)).toBe(true);
      expect(
        database.raw
          .prepare(
            'SELECT images_indexed AS i FROM recipes WHERE drive_file_id = ?',
          )
          .get('old'),
      ).toEqual({ i: 1 });
      const sent = await sentWhile(async () => {
        expect(await cover(1, PHOTO)).toBe(true);
      });
      expect(sent).toHaveLength(1);
    });

    it("indexes only the asking person's recipes", async () => {
      recipe(2, 'theirs', `>> images: ${PHOTO}\n`);
      expect(await cover(1, PHOTO)).toBe(false);
      expect(
        database.raw.prepare('SELECT images_indexed AS i FROM recipes').get(),
      ).toEqual({ i: 0 });
    });

    it('stops allowing a photo once the recipe that listed it is rewritten without it', async () => {
      await save(1, 'a', `>> images: ${PHOTO}\n`);
      await save(1, 'a', `>> images: ${OTHER}\n`);
      expect(await cover(1, PHOTO)).toBe(false);
      expect(await cover(1, OTHER)).toBe(true);
    });

    it('does not overwrite a recipe that was indexed from newer text while the old text was being read', async () => {
      recipe(1, 'a', `>> images: ${PHOTO}\n`);
      // Rewrite the recipe after the text was read but before the batch runs.
      const original = database.db.batch.bind(database.db);
      jest
        .spyOn(database.db, 'batch')
        .mockImplementationOnce(
          async (statements: Parameters<typeof original>[0]) => {
            await save(1, 'a', `>> images: ${OTHER}\n`);
            return original(statements);
          },
        );
      await new RecipeRepository(database.db).indexImages(1);
      expect(await cover(1, OTHER)).toBe(true);
      expect(await cover(1, PHOTO)).toBe(false);
    });
  });
});
