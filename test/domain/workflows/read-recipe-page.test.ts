import { describe, expect, it } from '@jest/globals';

import {
  ReadAppPage,
  ReadRecipePage,
} from '@/domain/workflows/read-recipe-page';
import { APP_MIGRATIONS } from '../../fixtures/db/migrations';
import { fakeDb } from '../../fixtures/db/fake-db';
import { sqliteDatabase } from '../../fixtures/db/sqlite-db';

/** A fake database whose batch returns canned rows. */
function dbReturning(results: unknown[]) {
  const fake = fakeDb({ batch: [results] });
  return {
    db: fake.db,
    get queries() {
      return fake.calls.filter((c) => c.method === 'select').length;
    },
    get batched() {
      return fake.batches[0]?.length;
    },
  };
}

describe('ReadRecipePage', () => {
  it('reads everything the page needs in one batch', async () => {
    const recipe = { drive_file_id: 'r1', name: 'R.cook', source: '' };
    const similar = { drive_file_id: 's1', name: 'S.cook', source: '' };
    const stub = dbReturning([
      [recipe],
      [{ id: 'r1' }],
      [{ similar: '[{"id":"s1","title":"S"}]' }],
      [similar],
      [{ id: 's1' }],
      [{ units: 'metric', epoch: 4 }],
    ]);
    const rows = await new ReadRecipePage(stub.db).run(1, 'r1');
    expect(stub.queries).toBe(6);
    expect(stub.batched).toBe(6);
    expect(rows).toEqual({
      recipe,
      favourite: true,
      similarJson: '[{"id":"s1","title":"S"}]',
      similarRecipes: [similar],
      similarFavouriteIds: ['s1'],
      units: 'metric',
      sessionEpoch: 4,
    });
  });

  it('copes with a recipe that has no favourite, similar list or user row', async () => {
    const stub = dbReturning([[], [], [], [], [], []]);
    const rows = await new ReadRecipePage(stub.db).run(1, 'gone');
    expect(stub.batched).toBe(6);
    expect(rows).toEqual({
      favourite: false,
      similarJson: null,
      similarRecipes: [],
      similarFavouriteIds: [],
      units: null,
    });
  });
});

describe('ReadAppPage', () => {
  it('reads the user, recipes and hearts without touching the embeddings table', async () => {
    const made = sqliteDatabase(...APP_MIGRATIONS);
    made.raw.exec(`
      INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (1, 's', 'a@b.c', 't', 't');
      INSERT INTO recipes (user_id, drive_file_id, name, source, embedded_at, first_opened_at, last_opened_at) VALUES (1, 'a', 'a.cook', '', 'stamp', 't', 't');
      INSERT INTO favourites (user_id, drive_file_id, created_at) VALUES (1, 'a', 't');
    `);
    const sent: string[] = [];
    const prepare = made.raw.prepare.bind(made.raw);
    made.raw.prepare = (sql: string) => {
      sent.push(sql);
      return prepare(sql);
    };
    const rows = await new ReadAppPage(made.db).run(1);
    expect(rows.recipes.map((r) => r.embedded_at)).toEqual(['stamp']);
    expect(rows.favouriteIds).toEqual(['a']);
    expect(sent).toHaveLength(3);
    expect(sent.some((sql) => sql.includes('embeddings'))).toBe(false);
  });
});
