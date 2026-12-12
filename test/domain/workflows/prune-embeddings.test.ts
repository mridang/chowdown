import { describe, expect, it } from '@jest/globals';

import { PruneEmbeddings } from '@/domain/workflows/prune-embeddings';
import { StoreEmbedding } from '@/domain/workflows/store-embedding';
import { fakeDb } from '../../fixtures/db/fake-db';
import {
  stamps,
  vector,
  withRecipes,
} from '../../fixtures/db/embedded-recipes';

describe('PruneEmbeddings', () => {
  it('deletes nothing when every cached file is still in the folder', async () => {
    const { db, calls } = fakeDb({ select: [[{ id: 'a' }, { id: 'b' }]] });
    await new PruneEmbeddings(db).run(1, ['a', 'b', 'c']);
    expect(calls.some((c) => c.method === 'delete')).toBe(false);
  });

  it('deletes the files that are gone, a few ids at a time', async () => {
    const cached = Array.from({ length: 120 }, (_, index) => ({
      id: `f${index}`,
    }));
    const { db, calls } = fakeDb({ select: [cached] });
    await new PruneEmbeddings(db).run(1, ['f0']);
    expect(calls.filter((c) => c.method === 'delete')).toHaveLength(3);
  });

  it('clears the recipe stamp together with the embedding of a file gone from the folder', async () => {
    const made = withRecipes('a', 'b');
    const store = new StoreEmbedding(made.db);
    await store.run(vector('a'));
    await store.run(vector('b'));
    await new PruneEmbeddings(made.db).run(1, ['a']);
    expect(stamps(made)).toEqual({ a: true, b: false });
    expect(
      made.raw.prepare('SELECT drive_file_id FROM embeddings').all(),
    ).toEqual([{ drive_file_id: 'a' }]);
  });
});
