import { describe, expect, it } from '@jest/globals';

import { FavouriteRepository } from '@/domain/modules/favourites/repository';
import { fakeDb } from '../../../fixtures/db/fake-db';

describe('FavouriteRepository.isFavourite', () => {
  it('is true when the heart is there', async () => {
    const { db } = fakeDb({ select: [[{ id: 'a' }]] });
    expect(await new FavouriteRepository(db).isFavourite(1, 'a')).toBe(true);
  });

  it('is false when it is not', async () => {
    const { db } = fakeDb({ select: [[]] });
    expect(await new FavouriteRepository(db).isFavourite(1, 'a')).toBe(false);
  });
});

describe('FavouriteRepository.listIds', () => {
  it('lists the recipe ids the user has hearted', async () => {
    const { db } = fakeDb({ select: [[{ id: 'a' }, { id: 'b' }]] });
    expect(await new FavouriteRepository(db).listIds(1)).toEqual(['a', 'b']);
  });
});

describe('FavouriteRepository.set', () => {
  it('adds a heart without minding one that is already there', async () => {
    const { db, calls } = fakeDb();
    expect(await new FavouriteRepository(db).set(1, 'a', true)).toBe(true);
    expect(calls.some((c) => c.method === 'onConflictDoNothing')).toBe(true);
    expect(calls.find((c) => c.method === 'values')?.args[0]).toMatchObject({
      user_id: 1,
      drive_file_id: 'a',
    });
  });

  it('removes a heart, and reports it gone', async () => {
    const { db, calls } = fakeDb();
    expect(await new FavouriteRepository(db).set(1, 'a', false)).toBe(false);
    expect(calls.some((c) => c.method === 'delete')).toBe(true);
    expect(calls.some((c) => c.method === 'insert')).toBe(false);
  });
});
