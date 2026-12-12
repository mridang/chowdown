import { describe, expect, it } from '@jest/globals';

import { isObject } from '@/domain/pure/http/api/json';
import { StoreEmbedding } from '@/domain/workflows/store-embedding';
import { fakeDb, firstArgOf } from '../../fixtures/db/fake-db';
import {
  stamps,
  vector,
  withRecipes,
} from '../../fixtures/db/embedded-recipes';

const collator = new Intl.Collator();

describe('StoreEmbedding', () => {
  it('inserts, and on a conflict updates title, time and vector', async () => {
    const { db, calls } = fakeDb();
    await new StoreEmbedding(db).run({
      user_id: 1,
      drive_file_id: 'a',
      title: 'A',
      modified_time: 't',
      vector: '[1]',
    });
    const set = firstArgOf(calls, 'onConflictDoUpdate')['set'];
    expect(
      isObject(set)
        ? Object.keys(set).toSorted((a, b) => collator.compare(a, b))
        : set,
    ).toEqual(['modified_time', 'title', 'vector']);
  });

  it('stamps the recipe as embedded when its embedding is stored', async () => {
    const made = withRecipes('a', 'b');
    await new StoreEmbedding(made.db).run(vector('a'));
    expect(stamps(made)).toEqual({ a: true, b: false });
  });
});
