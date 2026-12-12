import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { fakeHeaders } from '../../../../../../domain/modules/identity/auth-test-kit';
import {
  addRecipe,
  fakeGoogle,
  fromApp,
  openWorld,
  signIn,
} from '../../../../world';
import type { World } from '../../../../world';

const START_DQUOTE = /^"/u;

// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { DELETE, GET, PUT } =
  await import('@/app/api/recipes/[id]/notes/[note_id]/route');

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

const SOURCE =
  '>> title: Curry\n\nCook @onion{1}.\n\n-- [note] First\n-- [note] Second\n';

/** The context Next hands a handler for `/api/recipes/:id/notes/:note_id`. */
const ctx = (noteId: string, id = 'f1') => ({
  params: Promise.resolve({ id, note_id: noteId }),
});

/** Sign in with Drive and cache `f1` with two notes, in the cache and in the fake Drive. */
async function withNotes() {
  const uid = await signIn(world, { drive: true });
  addRecipe(world, uid, 'f1', SOURCE, 'Curry.cook');
  return fakeGoogle({ f1: { name: 'Curry.cook', content: SOURCE } });
}

describe('GET /api/recipes/:id/notes/:note_id', () => {
  it('answers 401 when nobody is signed in', async () => {
    const res = await GET(fromApp('GET', '/x'), ctx('1'));
    expect(res.status).toBe(401);
  });

  it('answers the note at that position', async () => {
    await withNotes();
    const res = await GET(fromApp('GET', '/x'), ctx('2'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: '2',
      scope: 'GENERAL',
      text: 'Second',
    });
  });

  it.each(['3', '0', 'abc', '-1'])(
    'answers 404 for the note id %s',
    async (id) => {
      await withNotes();
      const res = await GET(fromApp('GET', '/x'), ctx(id));
      expect(res.status).toBe(404);
    },
  );

  it('answers 404 for a recipe the person does not have', async () => {
    await signIn(world);
    const res = await GET(fromApp('GET', '/x'), ctx('1', 'none'));
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/recipes/:id/notes/:note_id', () => {
  const replace = async (
    noteId: string,
    json: unknown,
    headers: Record<string, string> = {},
  ) => PUT(fromApp('PUT', '/x', { json, headers }), ctx(noteId));

  it('answers 401 when nobody is signed in', async () => {
    const res = await replace('1', { text: 'x' });
    expect(res.status).toBe(401);
  });

  it('replaces the note in the Drive file and answers 200 with the new ETag', async () => {
    const google = await withNotes();
    const res = await replace('1', { text: 'Changed' });
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toMatch(START_DQUOTE);
    expect(google.files.get('f1')?.content).toContain('Changed');
    expect(google.files.get('f1')?.content).not.toContain('First');
  });

  it('answers 400 for a note without text', async () => {
    await withNotes();
    const res = await replace('1', {});
    expect(res.status).toBe(400);
  });

  it('answers 404 for a note that does not exist', async () => {
    await withNotes();
    const missing = await replace('9', { text: 'x' });
    expect(missing.status).toBe(404);
    const malformed = await replace('abc', { text: 'x' });
    expect(malformed.status).toBe(404);
  });

  it('answers 412 when If-Match is stale', async () => {
    await withNotes();
    const res = await replace('1', { text: 'x' }, { 'if-match': '"stale"' });
    expect(res.status).toBe(412);
  });
});

describe('DELETE /api/recipes/:id/notes/:note_id', () => {
  const remove = async (noteId: string, headers: Record<string, string> = {}) =>
    DELETE(fromApp('DELETE', '/x', { headers }), ctx(noteId));

  it('answers 401 when nobody is signed in', async () => {
    const res = await remove('1');
    expect(res.status).toBe(401);
  });

  it('answers 403 for a request from another site', async () => {
    await withNotes();
    const res = await remove('1', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });

  it('removes the note from the Drive file and answers 204 with the new ETag', async () => {
    const google = await withNotes();
    const res = await remove('1');
    expect(res.status).toBe(204);
    expect(res.headers.get('etag')).toMatch(START_DQUOTE);
    expect(google.files.get('f1')?.content).not.toContain('First');
    expect(google.files.get('f1')?.content).toContain('Second');
  });

  it('answers 404 for a note that does not exist', async () => {
    await withNotes();
    const res = await remove('7');
    expect(res.status).toBe(404);
  });

  it('answers 404 for a recipe the person does not have', async () => {
    await signIn(world, { drive: true });
    fakeGoogle();
    const res = await DELETE(fromApp('DELETE', '/x'), ctx('1', 'none'));
    expect(res.status).toBe(404);
  });
});
