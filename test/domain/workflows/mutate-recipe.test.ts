import { describe, expect, it } from '@jest/globals';

import { entityTag } from '@/domain/pure/http/api';
import { MutateRecipe } from '@/domain/workflows/mutate-recipe';
import { aRecipe } from '../../fixtures/recipe';
import { aUser } from '../../fixtures/user';

const user = aUser({ id: 4 });
const CURRENT = '>> title: A\n\nCook.\n';

/** An edit that appends a line, or one that changes nothing. */
const append = (current: string) => ({
  ok: true as const,
  source: `${current}more\n`,
  value: 'v',
});
const unchanged = (current: string) => ({
  ok: true as const,
  source: current,
  value: 'same',
});

/** A workflow over a Drive holding `files` and the recipes the user owns. */
function world(
  files: Readonly<Record<string, string>>,
  options: Readonly<{
    owned?: readonly string[];
    readFails?: string;
    writeFails?: string;
  }> = {},
) {
  const owned = options.owned ?? Object.keys(files);
  const reads: string[] = [];
  const writes: string[][] = [];
  const cached: string[][] = [];
  const workflow = new MutateRecipe(
    {
      accessTokenFor: async () => 'tok',
      getFileContent: async (id) => {
        reads.push(id);
        if (options.readFails) {
          throw new Error(options.readFails);
        }
        const text = files[id];
        if (text === undefined) {
          throw new Error(`Drive GET /files/${id} -> 404 not found`);
        }
        return text;
      },
      updateRecipeFile: async (id, source, token) => {
        if (options.writeFails) {
          throw new Error(options.writeFails);
        }
        writes.push([id, source, token]);
      },
    },
    {
      recipes: {
        findByFileId: async (_userId, id) =>
          owned.includes(id)
            ? aRecipe({ drive_file_id: id, name: `${id}.cook` })
            : undefined,
      },
    },
    {
      run: async (userId, id, name, source) => {
        cached.push([String(userId), id, name, source]);
      },
    },
  );
  return { workflow, reads, writes, cached };
}

describe('MutateRecipe', () => {
  it('writes the edit to Drive and refreshes the cache under the recipe name', async () => {
    const w = world({ a: 'one\n' });
    const out = await w.workflow.run(user, 'a', null, append);
    expect(out).toMatchObject({ kind: 'done', source: 'one\nmore\n' });
    expect(w.writes).toEqual([['a', 'one\nmore\n', 'tok']]);
    expect(w.cached).toEqual([['4', 'a', 'a.cook', 'one\nmore\n']]);
  });

  it('returns the new entity tag and the edit value', async () => {
    const w = world({ a: CURRENT });
    const out = await w.workflow.run(user, 'a', null, append);
    expect(out).toMatchObject({ kind: 'done', value: 'v' });
    expect(out.kind === 'done' && out.etag).toBe(
      await entityTag(`${CURRENT}more\n`),
    );
  });

  it('writes nothing for an edit that changes nothing', async () => {
    const w = world({ a: 'one\n' });
    expect(await w.workflow.run(user, 'a', null, unchanged)).toMatchObject({
      kind: 'done',
    });
    expect(w.writes).toEqual([]);
    expect(w.cached).toEqual([]);
  });

  it('is not found for a recipe the user does not own, without reading Drive', async () => {
    const w = world({ a: 'x' }, { owned: [] });
    expect(await w.workflow.run(user, 'a', null, append)).toEqual({
      kind: 'not-found',
    });
    expect(w.reads).toEqual([]);
  });

  it('is not found when the file has gone from Drive', async () => {
    const w = world({}, { owned: ['a'] });
    expect(await w.workflow.run(user, 'a', null, append)).toEqual({
      kind: 'not-found',
    });
  });

  it('passes on any other Drive failure', async () => {
    const w = world({}, { owned: ['a'], readFails: 'Drive GET -> 500 boom' });
    await expect(w.workflow.run(user, 'a', null, append)).rejects.toThrow(
      '500',
    );
  });

  it('refuses a stale If-Match without writing', async () => {
    const w = world({ a: 'one\n' });
    expect(await w.workflow.run(user, 'a', '"stale"', append)).toEqual({
      kind: 'precondition-failed',
    });
    expect(w.writes).toEqual([]);
  });

  it('accepts a current If-Match', async () => {
    const w = world({ a: CURRENT });
    const out = await w.workflow.run(
      user,
      'a',
      await entityTag(CURRENT),
      append,
    );
    expect(out.kind).toBe('done');
  });

  it('passes on an invalid edit without writing', async () => {
    const w = world({ a: CURRENT });
    const out = await w.workflow.run(user, 'a', null, () => ({
      ok: false,
      errors: ['bad'],
    }));
    expect(out).toEqual({ kind: 'invalid', errors: ['bad'] });
    expect(w.writes).toEqual([]);
  });

  it('treats a missing target as not found', async () => {
    const w = world({ a: CURRENT });
    const out = await w.workflow.run(user, 'a', null, () => ({
      ok: false,
      missing: true,
    }));
    expect(out).toEqual({ kind: 'not-found' });
  });

  it('lets a Drive write failure propagate so the caller can answer 502', async () => {
    const w = world({ a: CURRENT }, { writeFails: 'Drive 500' });
    await expect(w.workflow.run(user, 'a', null, append)).rejects.toThrow(
      'Drive 500',
    );
    expect(w.cached).toEqual([]);
  });
});
