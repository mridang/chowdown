import { describe, expect, it, jest } from '@jest/globals';
import { setFavouriteAndTag } from '@/domain/recipe/favourite';
import { createKeyedQueue } from '@/domain/pure/async';
import { asCalls } from '../../calls';

import { aUser } from '../../fixtures/user';
import { fakeDb } from '../../fixtures/db/fake-db';
import type { User } from '@/domain/modules/identity/users';
import type { FavouriteDeps } from '@/domain/recipe/favourite';

const { db } = fakeDb();

/** A user with or without a Drive connection. */
const user = (token: string | null) =>
  aUser({ id: 3, refresh_token_enc: token });

/** Fake collaborators; `background` work is collected to await in the test. */
function fakes(
  options: {
    user?: User;
    file?: string;
    row?: { name: string };
  } = {},
) {
  const background: Promise<unknown>[] = [];
  const hasUser = 'user' in options;
  // The heart table: the last state saved is what the file update reads.
  const heart = { on: false };
  const queue = createKeyedQueue();
  const deps: FavouriteDeps = {
    database: () => db,
    saveHeart: jest.fn<FavouriteDeps['saveHeart']>(
      async (_db, _uid, _id, on) => {
        heart.on = on;
        return on;
      },
    ),
    readHeart: async () => heart.on,
    serialise: queue.run,
    findUser: async () => (hasUser ? options.user : user('sealed')),
    accessToken: async () => 'tok',
    readFile: jest.fn(async () => options.file ?? '>> title: A\n\nCook.\n'),
    writeFile: jest.fn(async () => undefined),
    findRecipe: async () =>
      'row' in options ? options.row : { name: 'A.cook' },
    index: jest.fn(async () => undefined),
    background: (work) => {
      background.push(work);
    },
  };
  return { deps, settle: async () => Promise.all(background), heart };
}

describe('setFavouriteAndTag', () => {
  it('answers from the table straight away and mirrors the marker later', async () => {
    const { deps, settle } = fakes();
    expect(await setFavouriteAndTag(3, 'f1', true, deps)).toBe(true);
    expect(asCalls(deps.saveHeart)).toHaveBeenCalledWith(db, 3, 'f1', true);
    // The file is only touched by the queued background work.
    expect(deps.writeFile).not.toHaveBeenCalled();
    await settle();
    expect(asCalls(deps.writeFile)).toHaveBeenCalledWith(
      'f1',
      expect.stringContaining('>> favourite: true'),
      'tok',
    );
  });

  it('refreshes the cache without re-embedding after writing the marker', async () => {
    const { deps, settle } = fakes();
    await setFavouriteAndTag(3, 'f1', true, deps);
    await settle();
    expect(asCalls(deps.index)).toHaveBeenCalledWith(
      db,
      3,
      'f1',
      'A.cook',
      expect.stringContaining('>> favourite: true'),
    );
  });

  it('removes the marker when un-hearting', async () => {
    const { deps, settle } = fakes({
      file: '>> title: A\n>> favourite: true\n\nCook.\n',
    });
    expect(await setFavouriteAndTag(3, 'f1', false, deps)).toBe(false);
    await settle();
    expect(asCalls(deps.writeFile)).toHaveBeenCalledWith(
      'f1',
      '>> title: A\n\nCook.\n',
      'tok',
    );
  });

  it('leaves the file alone when it already says the right thing', async () => {
    const { deps, settle } = fakes({ file: '>> favourite: true\n\nCook.\n' });
    expect(await setFavouriteAndTag(3, 'f1', true, deps)).toBe(true);
    await settle();
    expect(asCalls(deps.writeFile).mock.calls).toEqual([]);
    expect(asCalls(deps.index).mock.calls).toEqual([]);
  });

  it('keeps the heart in the app only for someone without Drive', async () => {
    const { deps, settle } = fakes({ user: user(null) });
    expect(await setFavouriteAndTag(3, 'f1', true, deps)).toBe(true);
    await settle();
    expect(deps.readFile).not.toHaveBeenCalled();
    expect(deps.writeFile).not.toHaveBeenCalled();
  });

  it('does nothing in Drive when the account has gone', async () => {
    // eslint-disable-next-line sonarjs/no-undefined-assignment -- the key must be present with the value undefined, because the test is about an absent value and null means something else
    const { deps, settle } = fakes({ user: undefined });
    expect(await setFavouriteAndTag(3, 'f1', true, deps)).toBe(true);
    await settle();
    expect(asCalls(deps.readFile).mock.calls).toEqual([]);
    expect(asCalls(deps.writeFile).mock.calls).toEqual([]);
  });

  it('skips the cache refresh for a recipe that is not cached', async () => {
    // eslint-disable-next-line sonarjs/no-undefined-assignment -- the key must be present with the value undefined, because the test is about an absent value and null means something else
    const { deps, settle } = fakes({ row: undefined });
    expect(await setFavouriteAndTag(3, 'f1', true, deps)).toBe(true);
    await settle();
    expect(asCalls(deps.writeFile)).toHaveBeenCalledWith(
      'f1',
      expect.stringContaining('>> favourite: true'),
      'tok',
    );
    expect(asCalls(deps.index).mock.calls).toEqual([]);
  });
});

describe('setFavouriteAndTag with quick repeated clicks', () => {
  it('writes the state the person ended on, once, however many times they toggled', async () => {
    const { deps, settle } = fakes();
    await setFavouriteAndTag(3, 'f1', true, deps);
    await setFavouriteAndTag(3, 'f1', false, deps);
    await setFavouriteAndTag(3, 'f1', true, deps);
    await settle();
    const write = asCalls(deps.writeFile);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(
      'f1',
      expect.stringContaining('>> favourite: true'),
      'tok',
    );
  });

  it('ends with the marker off when the last click un-hearted', async () => {
    const { deps, settle } = fakes({ file: '>> favourite: true\n\nCook.\n' });
    await setFavouriteAndTag(3, 'f1', true, deps);
    await setFavouriteAndTag(3, 'f1', false, deps);
    await settle();
    expect(asCalls(deps.writeFile)).toHaveBeenLastCalledWith(
      'f1',
      '\nCook.\n',
      'tok',
    );
  });

  it('never runs two updates of the same file at once', async () => {
    const running = { now: 0, most: 0 };
    const { deps, settle } = fakes();
    const slow: FavouriteDeps = {
      ...deps,
      readFile: async () => {
        running.now += 1;
        running.most = Math.max(running.most, running.now);
        await new Promise((resolve) => {
          setTimeout(resolve, 5);
        });
        running.now -= 1;
        return '>> title: A\n';
      },
    };
    await setFavouriteAndTag(3, 'f1', true, slow);
    await new Promise((resolve) => {
      setTimeout(resolve, 1);
    });
    await setFavouriteAndTag(3, 'f1', false, slow);
    await setFavouriteAndTag(3, 'f1', true, slow);
    await settle();
    expect(running.most).toBe(1);
  });

  it('keeps different recipes independent', async () => {
    const { deps, settle } = fakes();
    await setFavouriteAndTag(3, 'f1', true, deps);
    await setFavouriteAndTag(3, 'f2', true, deps);
    await settle();
    const written = asCalls(deps.writeFile).mock.calls.map(([id]) => id);
    expect(written).toEqual(['f1', 'f2']);
  });
});
