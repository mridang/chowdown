import { describe, expect, it } from '@jest/globals';

import { SyncDrive } from '@/domain/workflows/sync-drive';
import { aUser } from '../../fixtures/user';

/** The user's cached recipes, as the one shared read returns them. */
const cachedRows = [
  {
    drive_file_id: 'a',
    modified_time: null,
    tags: null,
    last_opened_at: '2025-01-01T00:00:00.000Z',
  },
];

const user = aUser({ id: 7, recipes_folder_id: 'folder' });

/** A workflow over small fakes that record what they were asked, in order. */
function world(
  options: Readonly<{ tokenFails?: boolean; listFails?: boolean }> = {},
) {
  const calls: string[] = [];
  const asked: unknown[][] = [];
  const sync = new SyncDrive(
    {
      accessTokenFor: async () => {
        calls.push('token');
        if (options.tokenFails) {
          throw new Error('not connected');
        }
        return 'tok';
      },
      recipesFolderFor: async (person) => {
        calls.push('folder');
        return person.recipes_folder_id ?? 'new-folder';
      },
      listRecipeFiles: async (folderId, token) => {
        calls.push('list');
        asked.push([folderId, token]);
        if (options.listFails) {
          throw new Error('Drive down');
        }
        return [
          { id: 'a', name: 'A.cook' },
          { id: 'b', name: 'B.cook' },
        ];
      },
    },
    {
      recipes: {
        listCachedRows: async () => {
          calls.push('listCached');
          return cachedRows;
        },
        deleteNotIn: async (...args: unknown[]) => {
          calls.push('deleteNotIn');
          asked.push(args);
        },
      },
      syncTags: async (...args: unknown[]) => {
        calls.push('syncTags');
        asked.push(args);
        return new Map<string, Readonly<Record<string, readonly string[]>>>();
      },
    },
    {
      run: async (userId) => {
        calls.push('pruneEmbeddings');
        asked.push([userId]);
      },
    },
    () => '2026-01-01T00:00:00.000Z',
  );
  return { sync, calls, asked };
}

describe('SyncDrive', () => {
  it('lists the folder, refreshes the tags, prunes, and counts the files', async () => {
    const { sync, calls, asked } = world();
    expect(await sync.run(user)).toBe(2);
    expect(calls).toEqual([
      'token',
      'folder',
      'list',
      'listCached',
      'syncTags',
      'deleteNotIn',
      'pruneEmbeddings',
    ]);
    expect(asked[0]).toEqual(['folder', 'tok']);
  });

  it('spares anything saved after the sync began when pruning', async () => {
    const { sync, asked } = world();
    await sync.run(user);
    expect(asked).toContainEqual([
      7,
      ['a', 'b'],
      '2026-01-01T00:00:00.000Z',
      cachedRows,
    ]);
    expect(asked).toContainEqual([7]);
  });

  it('reads the cached recipes once and hands the same rows to the tag sync', async () => {
    const { sync, calls, asked } = world();
    await sync.run(user);
    expect(calls.filter((c) => c === 'listCached')).toHaveLength(1);
    expect(asked).toContainEqual([
      7,
      [
        { id: 'a', name: 'A.cook' },
        { id: 'b', name: 'B.cook' },
      ],
      'tok',
      cachedRows,
    ]);
  });

  it('touches nothing when Drive is not connected', async () => {
    const { sync, calls } = world({ tokenFails: true });
    await expect(sync.run(user)).rejects.toThrow('not connected');
    expect(calls).toEqual(['token']);
  });

  it('does not prune when listing the folder fails', async () => {
    const { sync, calls } = world({ listFails: true });
    await expect(sync.run(user)).rejects.toThrow('Drive down');
    expect(calls).not.toContain('deleteNotIn');
    expect(calls).not.toContain('pruneEmbeddings');
  });
});
