import { describe, expect, it, jest } from '@jest/globals';
import { DriveNotConnectedError } from '@/domain/modules/drive/access';
import { LoadCollection } from '@/domain/workflows/load-collection';
import { asCalls } from '../../calls';

import { aRecipe } from '../../fixtures/recipe';
import { aUser } from '../../fixtures/user';
import type { SessionPayload } from '@/domain/modules/identity/session';
import type { User } from '@/domain/modules/identity/users';
import type { AppPageRows } from '@/domain/workflows/read-recipe-page';

/** What the workflow reaches out to, as small fakes the tests hand in. */
interface CollectionDeps {
  readonly session: () => Promise<SessionPayload | null>;
  readonly pageRows: (userId: number) => Promise<AppPageRows>;
  readonly claimLease: (userId: number) => Promise<boolean>;
  readonly sync: (user: Readonly<User>) => Promise<void>;
  readonly claimBackfill: (userId: number) => Promise<boolean>;
  readonly backfill: (userId: number, limit: number) => Promise<void>;
  readonly background: (work: Promise<unknown>) => void;
  readonly redirect: (to: string) => never;
}

/** Load the collection through the workflow built over `deps`. */
const loadCollection = async (deps: CollectionDeps) =>
  new LoadCollection(
    { getSession: deps.session },
    {
      claimDriveLease: deps.claimLease,
      claimBackfillLease: deps.claimBackfill,
    },
    { run: deps.pageRows },
    {
      run: async (user) => {
        await deps.sync(user);
        return 0;
      },
    },
    {
      backfill: async (userId, limit) => {
        await deps.backfill(userId, limit ?? 20);
        return 0;
      },
    },
    { background: deps.background, redirect: deps.redirect },
  ).run();

/** Thrown by the fake redirect so a test can see where it went. */
class RedirectedError extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
    this.name = 'RedirectedError';
  }
}

/** A signed-in session whose Drive hint can be set. */
const session = (drive: boolean | undefined = true) =>
  ({ uid: 1, email: 'a@b.c', exp: 0, drive }) as SessionPayload;

/** Page rows for a user with the given token, recipes and how many carry an embedding stamp. */
function rows(
  options: {
    token?: string | null;
    folder?: string | null;
    recipes?: number;
    embedded?: number;
    user?: boolean;
    epoch?: number;
  } = {},
): AppPageRows {
  const {
    token = 'sealed',
    folder = 'folder',
    recipes = 2,
    user,
    epoch,
    embedded,
  } = options;
  return {
    user:
      user === false
        ? undefined
        : aUser({
            id: 1,
            refresh_token_enc: token,
            recipes_folder_id: folder,
            session_epoch: epoch ?? 0,
          }),
    // The first `embedded` recipes carry an embedding stamp, the rest do not.
    recipes: Array.from({ length: recipes }, (_, index) =>
      aRecipe({
        drive_file_id: `r${index}`,
        parse_error: null,
        embedded_at: index < (embedded ?? recipes) ? 'stamp' : null,
      }),
    ),
    favouriteIds: ['r0'],
  };
}

/** Fake collaborators; `reads` are the successive answers of the page query. */
function fakes(
  reads: readonly AppPageRows[],
  overrides: Partial<CollectionDeps> = {},
) {
  const background: Promise<unknown>[] = [];
  const pageRows = jest.fn<CollectionDeps['pageRows']>();
  for (const read of reads) {
    pageRows.mockResolvedValueOnce(read);
  }
  const deps: CollectionDeps = {
    session: async () => session(),
    pageRows,
    claimLease: jest.fn<CollectionDeps['claimLease']>(async () => true),
    sync: jest.fn(async () => undefined),
    claimBackfill: jest.fn<CollectionDeps['claimBackfill']>(async () => true),
    backfill: jest.fn(async () => undefined),
    background: (work) => {
      background.push(work);
    },
    redirect: (to) => {
      throw new RedirectedError(to);
    },
    ...overrides,
  };
  return { deps, background, pageRows };
}

describe('loadCollection', () => {
  it('sends someone signed out home', async () => {
    const { deps } = fakes([], { session: async () => null });
    await expect(loadCollection(deps)).rejects.toMatchObject({
      to: '/',
    });
  });

  it('clears the session of an account that is gone, instead of looping home', async () => {
    const { deps } = fakes([rows({ user: false })]);
    await expect(loadCollection(deps)).rejects.toMatchObject({
      to: '/auth/refresh',
    });
  });

  it('clears a session the person ended by signing out everywhere', async () => {
    const { deps } = fakes([rows({ epoch: 1 })], {
      session: async () => ({ ...session(), ep: 0 }),
    });
    await expect(loadCollection(deps)).rejects.toMatchObject({
      to: '/auth/refresh',
    });
  });

  it('accepts a session issued under the current epoch', async () => {
    const { deps } = fakes([rows({ epoch: 2 })], {
      session: async () => ({ ...session(), ep: 2 }),
    });
    await expect(loadCollection(deps)).resolves.toBeDefined();
  });

  it('shows the cache and refreshes from Drive in the background', async () => {
    const { deps, background } = fakes([rows()]);
    const collection = await loadCollection(deps);
    expect(collection.recipes).toHaveLength(2);
    expect(collection.favouriteIds).toEqual(['r0']);
    expect(collection.drive).toEqual({
      connected: true,
      reconnect: false,
      unreachable: false,
    });
    await Promise.all(background);
    expect(deps.sync).toHaveBeenCalledTimes(1);
    expect(background).toHaveLength(1);
    expect(deps.backfill).not.toHaveBeenCalled();
  });

  it('does not start another sync while one started within the last minute', async () => {
    const { deps, background } = fakes([rows()], {
      claimLease: async () => false,
    });
    const collection = await loadCollection(deps);
    await Promise.all(background);
    expect(collection.recipes).toHaveLength(2);
    expect(asCalls(deps.sync).mock.calls).toEqual([]);
  });

  it('starts only one sync when several views arrive together', async () => {
    const turns = [true, false, false];
    const claimLease = jest.fn<CollectionDeps['claimLease']>(
      async () => turns.shift() ?? false,
    );
    const views = [0, 1, 2].map(() => fakes([rows()], { claimLease }));
    await Promise.all(
      views.map(async ({ deps, background }) => {
        await loadCollection(deps);
        await Promise.all(background);
      }),
    );
    const syncs = views.reduce(
      (total, { deps }) => total + asCalls(deps.sync).mock.calls.length,
      0,
    );
    expect(syncs).toBe(1);
  });

  it('tops up missing embeddings in the background, a few at a time', async () => {
    const { deps, background } = fakes([rows({ recipes: 3, embedded: 1 })]);
    await loadCollection(deps);
    await Promise.all(background);
    expect(asCalls(deps.backfill)).toHaveBeenCalledWith(1, 20);
    expect(background).toHaveLength(2);
  });

  it('does not top up for a recipe that failed to parse, which never gets an embedding', async () => {
    const page = rows({ recipes: 2, embedded: 1 });
    const { deps, background } = fakes([
      {
        ...page,
        recipes: [
          aRecipe({
            drive_file_id: 'a',
            parse_error: null,
            embedded_at: 'stamp',
          }),
          aRecipe({
            drive_file_id: 'b',
            parse_error: 'bad line',
            embedded_at: null,
          }),
        ],
      },
    ]);
    const collection = await loadCollection(deps);
    await Promise.all(background);
    expect(collection.recipes).toHaveLength(2);
    expect(asCalls(deps.backfill).mock.calls).toEqual([]);
  });

  it('leaves the top-up alone while another request holds the lease on it', async () => {
    const { deps, background } = fakes([rows({ recipes: 3, embedded: 1 })], {
      claimBackfill: async () => false,
    });
    const collection = await loadCollection(deps);
    await Promise.all(background);
    expect(collection.recipes).toHaveLength(3);
    expect(asCalls(deps.backfill).mock.calls).toEqual([]);
  });

  it('syncs and waits on a first visit, then reads again', async () => {
    const { deps, background, pageRows } = fakes([
      rows({ recipes: 0 }),
      rows({ recipes: 3 }),
    ]);
    const collection = await loadCollection(deps);
    expect(deps.sync).toHaveBeenCalledTimes(1);
    expect(pageRows).toHaveBeenCalledTimes(2);
    expect(collection.recipes).toHaveLength(3);
    // Waited for inline, so the sync is not also queued for later.
    expect(background).toHaveLength(0);
    // And recorded, so the next view does not start another straight away.
    expect(deps.claimLease).toHaveBeenCalledTimes(1);
  });

  it('shows what is cached on a first visit when a sync has just started elsewhere', async () => {
    const { deps } = fakes([rows({ recipes: 0 }), rows({ recipes: 0 })], {
      claimLease: async () => false,
    });
    const collection = await loadCollection(deps);
    expect(deps.sync).not.toHaveBeenCalled();
    expect(collection.drive).toEqual({
      connected: true,
      reconnect: false,
      unreachable: false,
    });
  });

  it('reports Drive unreachable when a first sync fails for a passing reason', async () => {
    const { deps } = fakes([rows({ recipes: 0 }), rows({ recipes: 0 })], {
      sync: async () => {
        throw new Error('network blip');
      },
    });
    const collection = await loadCollection(deps);
    expect(collection.drive).toEqual({
      connected: true,
      reconnect: false,
      unreachable: true,
    });
  });

  it('asks to reconnect when Google rejected the login during a first sync', async () => {
    const { deps } = fakes([rows({ recipes: 0 }), rows({ recipes: 0 })], {
      session: async () => session(false),
      sync: async () => {
        throw new DriveNotConnectedError();
      },
    });
    const collection = await loadCollection(deps);
    expect(collection.drive).toEqual({
      connected: false,
      reconnect: true,
      unreachable: false,
    });
  });

  it('does not sync for someone who never connected Drive', async () => {
    const { deps } = fakes([rows({ token: null, folder: null })], {
      session: async () => session(false),
    });
    const collection = await loadCollection(deps);
    expect(deps.sync).not.toHaveBeenCalled();
    expect(deps.claimLease).not.toHaveBeenCalled();
    expect(collection.drive).toEqual({
      connected: false,
      reconnect: false,
      unreachable: false,
    });
  });
});
