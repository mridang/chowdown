import { describe, expect, it } from '@jest/globals';

import { EmbeddingRepository } from '@/domain/modules/search';
import { fakeDb } from '../../../fixtures/db/fake-db';

describe('EmbeddingRepository', () => {
  it("lists the user's cached rows", async () => {
    const rows = [{ drive_file_id: 'a' }];
    const { db } = fakeDb({ select: [rows] });
    expect(await new EmbeddingRepository(db).list(1)).toBe(rows);
  });

  it('writes the similar lists in batches of 50', async () => {
    const lists = new Map(
      Array.from({ length: 120 }, (_, index) => [`f${index}`, '[]'] as const),
    );
    const { db, batches } = fakeDb();
    await new EmbeddingRepository(db).saveSimilarLists(1, lists);
    expect(batches.map((b) => b.length)).toEqual([50, 50, 20]);
  });

  it('does not touch the database for no lists', async () => {
    const { db, batches } = fakeDb();
    await new EmbeddingRepository(db).saveSimilarLists(
      1,
      new Map<string, string>(),
    );
    expect(batches).toEqual([]);
  });
});
