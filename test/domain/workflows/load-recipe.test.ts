import { describe, expect, it } from '@jest/globals';

import { DriveNotConnectedError } from '@/domain/modules/drive/access';
import { LoadRecipe } from '@/domain/workflows/load-recipe';
import { aRecipe } from '../../fixtures/recipe';
import { aUser } from '../../fixtures/user';
import type { SessionPayload } from '@/domain/modules/identity/session';
import type { User } from '@/domain/modules/identity/users';
import type { RecipePageRows } from '@/domain/workflows/read-recipe-page';

/** When the fake sessions expire (Unix seconds); nothing here reads it. */
const SESSION_EXPIRY = 2_000_000_000;

/** A cached recipe row, as far as the page needs it. */
const row = (id: string) =>
  aRecipe({
    drive_file_id: id,
    name: `${id}.cook`,
    source: `>> title: Recipe ${id}\n\nCook @onion{1}.\n`,
  });

/** Thrown by the fake redirect so a test can see where it went. */
class RedirectedError extends Error {
  constructor(readonly to: string) {
    super(`redirect ${to}`);
    this.name = 'RedirectedError';
  }
}

/** Page rows, with or without the recipe, for an account at the given epoch. */
const pageRows = (
  options: { recipe?: boolean; epoch?: number } = {},
): RecipePageRows => ({
  recipe: options.recipe === false ? undefined : row('r1'),
  favourite: false,
  similarJson: null,
  similarRecipes: [],
  similarFavouriteIds: [],
  units: null,
  sessionEpoch: 'epoch' in options ? options.epoch : 0,
});

/** What the fakes are told to do. */
interface Setup {
  readonly session?: SessionPayload | null;
  /** The successive answers of the page query; the last repeats. */
  readonly reads?: readonly RecipePageRows[];
  readonly user?: User | null;
  readonly lease?: boolean;
  /** The ids Drive lists, or an error to raise before listing. */
  readonly drive?: readonly string[] | Error;
}

/** The workflow over small fakes, with a record of what reached Drive. */
function world(setup: Setup = {}) {
  const driveCalls: string[] = [];
  const indexed: string[] = [];
  const reads = [...(setup.reads ?? [pageRows()])];
  const drive = setup.drive ?? [];
  const workflow = new LoadRecipe(
    {
      getSession: async () =>
        setup.session === undefined
          ? { uid: 1, email: 'a@b.c', exp: SESSION_EXPIRY }
          : setup.session,
      getCurrentUser: async () =>
        setup.user === undefined
          ? aUser({ id: 1, refresh_token_enc: 'sealed' })
          : setup.user,
    },
    { claimDriveLease: async () => setup.lease ?? true },
    {
      accessTokenFor: async () => {
        driveCalls.push('token');
        if (drive instanceof Error) {
          throw drive;
        }
        return 'tok';
      },
      recipesFolderFor: async () => 'folder',
      listRecipeFiles: async () => {
        driveCalls.push('list');
        const ids: readonly string[] = drive instanceof Error ? [] : drive;
        return ids.map((id) => ({ id, name: `${id}.cook` }));
      },
      getFileContent: async () => '>> title: A\n',
    },
    {
      run: async (_userId, id) => {
        indexed.push(id);
      },
    },
    {
      run: async () =>
        reads.length > 1
          ? (reads.shift() ?? pageRows())
          : (reads[0] ?? pageRows()),
    },
    {
      redirect: (to) => {
        throw new RedirectedError(to);
      },
    },
  );
  return { workflow, driveCalls, indexed };
}

describe('LoadRecipe', () => {
  it('sends someone signed out home', async () => {
    const { workflow } = world({ session: null });
    await expect(workflow.run('r1')).rejects.toMatchObject({ to: '/' });
  });

  it('returns the page data of a cached recipe without touching Drive', async () => {
    const { workflow, driveCalls } = world();
    const data = await workflow.run('r1');
    expect(data?.recipe.title).toBe('Recipe r1');
    expect(driveCalls).toEqual([]);
  });

  it('clears a session that was ended by signing out everywhere', async () => {
    const { workflow } = world({
      session: { uid: 1, email: 'a@b.c', ep: 0, exp: SESSION_EXPIRY },
      reads: [pageRows({ epoch: 1 })],
    });
    await expect(workflow.run('r1')).rejects.toMatchObject({
      to: '/auth/refresh',
    });
  });

  it('clears the session of an account that no longer exists', async () => {
    const { workflow } = world({
      // eslint-disable-next-line sonarjs/no-undefined-assignment -- the key must be present with the value undefined, because the test is about an absent value and null means something else
      reads: [pageRows({ epoch: undefined })],
    });
    await expect(workflow.run('r1')).rejects.toMatchObject({
      to: '/auth/refresh',
    });
  });

  it('looks in Drive once for a recipe the cache has never seen, and caches it', async () => {
    const { workflow, indexed } = world({
      reads: [pageRows({ recipe: false }), pageRows()],
      drive: ['r1'],
    });
    const data = await workflow.run('r1');
    expect(data?.recipe.title).toBe('Recipe r1');
    expect(indexed).toEqual(['r1']);
  });

  it('does not list the Drive folder again when a sync started within the last minute', async () => {
    const { workflow, driveCalls } = world({
      reads: [pageRows({ recipe: false })],
      lease: false,
    });
    expect(await workflow.run('made-up-id')).toBeNull();
    expect(driveCalls).toEqual([]);
  });

  it('answers null for an id Drive does not have either', async () => {
    const { workflow } = world({
      reads: [pageRows({ recipe: false })],
      drive: [],
    });
    expect(await workflow.run('r1')).toBeNull();
  });

  it('sends someone with no Drive connection to the list', async () => {
    const { workflow } = world({
      reads: [pageRows({ recipe: false })],
      user: aUser({ id: 1, refresh_token_enc: null }),
    });
    await expect(workflow.run('r1')).rejects.toMatchObject({ to: '/app' });
  });

  it('sends someone whose login lapsed during the lookup to the list', async () => {
    const { workflow } = world({
      reads: [pageRows({ recipe: false })],
      drive: new DriveNotConnectedError(),
    });
    await expect(workflow.run('r1')).rejects.toMatchObject({ to: '/app' });
  });
});
