import { describe, expect, it } from '@jest/globals';
import { z } from 'zod';

import {
  ImportRepository,
  RecipeRepository,
  RecipeService,
} from '@/domain/modules/recipes';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';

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
