import { describe, expect, it } from '@jest/globals';

import { DeleteRecipe } from '@/domain/workflows/delete-recipe';
import { aRecipe } from '../../fixtures/recipe';
import { aUser } from '../../fixtures/user';

const user = aUser({ id: 5 });

/** A workflow over small fakes; the user owns the ids in `owned`. */
function world(
  options: Readonly<{
    owned?: readonly string[];
    trash?: 'trashed' | 'missing' | 'refuses';
  }> = {},
) {
  const calls: string[] = [];
  const owned = options.owned ?? ['abc'];
  const workflow = new DeleteRecipe(
    {
      accessTokenFor: async () => 'tok',
      trashRecipeFile: async (id, token) => {
        calls.push(`trash ${id} ${token}`);
        if (options.trash === 'refuses') {
          throw new Error('Trash file failed: 403');
        }
        return options.trash ?? 'trashed';
      },
    },
    {
      recipes: {
        findByFileId: async (_userId, id) =>
          owned.includes(id) ? aRecipe({ drive_file_id: id }) : undefined,
      },
    },
    {
      run: async (userId, id) => {
        calls.push(`forget ${userId} ${id}`);
      },
    },
    {
      refreshSimilarLists: async (userId) => {
        calls.push(`refresh ${userId}`);
      },
    },
  );
  return { workflow, calls };
}

describe('DeleteRecipe', () => {
  it('trashes the file, then forgets the cache and refreshes the similar lists', async () => {
    const { workflow, calls } = world();
    expect(await workflow.run(user, 'abc')).toBe('deleted');
    expect(calls).toEqual(['trash abc tok', 'forget 5 abc', 'refresh 5']);
  });

  it('touches nothing for a recipe the user does not have', async () => {
    const { workflow, calls } = world({ owned: [] });
    expect(await workflow.run(user, 'abc')).toBe('not-found');
    expect(calls).toEqual([]);
  });

  it('still cleans the cache when the Drive file is already gone', async () => {
    const { workflow, calls } = world({ trash: 'missing' });
    expect(await workflow.run(user, 'abc')).toBe('deleted');
    expect(calls).toContain('forget 5 abc');
  });

  it('keeps the cache when Drive refuses, so the recipe stays visible', async () => {
    const { workflow, calls } = world({ trash: 'refuses' });
    await expect(workflow.run(user, 'abc')).rejects.toThrow('403');
    expect(calls).toEqual(['trash abc tok']);
  });
});
