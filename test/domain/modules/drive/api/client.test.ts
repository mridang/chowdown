import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { DriveService, createAccessTokenCache } from '@/domain/modules/drive';
import { isDriveFileId } from '@/domain/modules/drive/api';

const drive = new DriveService(
  { setRecipesFolderId: async () => {}, clearRefreshToken: async () => {} },
  { tokenKey: () => 'key', clientId: () => 'id', clientSecret: () => 'secret' },
  createAccessTokenCache(),
);
const trashRecipeFile = drive.trashRecipeFile.bind(drive);
const listRecipeFiles = drive.listRecipeFiles.bind(drive);
const createRecipeFile = drive.createRecipeFile.bind(drive);

const BOUNDARY = /boundary=(.+)$/u;

const realFetch = globalThis.fetch;

/** Make the next `fetch` answer with the given status. */
function respond(status: number, body = '') {
  const fetchMock = jest.fn<typeof fetch>(
    async () => new Response(body, { status }),
  );
  globalThis.fetch = fetchMock;
  return fetchMock;
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('trashRecipeFile', () => {
  it('marks the file trashed rather than deleting it', async () => {
    const fetchMock = respond(200, '{"id":"abc"}');
    expect(await trashRecipeFile('abc', 'tok')).toBe('trashed');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url instanceof Request ? url.url : String(url)).toContain(
      '/files/abc',
    );
    expect(init?.method).toBe('PATCH');
    const sent = init?.body;
    expect(JSON.parse(typeof sent === 'string' ? sent : '')).toEqual({
      trashed: true,
    });
  });

  it('reports a file that is already gone as missing', async () => {
    respond(404);
    expect(await trashRecipeFile('abc', 'tok')).toBe('missing');
  });

  it('throws on any other failure', async () => {
    respond(403, 'nope');
    await expect(trashRecipeFile('abc', 'tok')).rejects.toThrow('403');
  });
});

describe('listRecipeFiles', () => {
  /** Answer each call with the next page, in order. */
  function pages(...bodies: object[]) {
    const fetchMock = jest.fn<typeof fetch>();
    for (const body of bodies) {
      fetchMock.mockImplementationOnce(async () =>
        Response.json(body, { status: 200 }),
      );
    }
    globalThis.fetch = fetchMock;
    return fetchMock;
  }

  it('follows the paging so a big folder is read in full', async () => {
    const fetchMock = pages(
      { files: [{ id: '1', name: 'A.cook' }], nextPageToken: 'next-1' },
      { files: [{ id: '2', name: 'B.cook' }] },
    );
    const files = await listRecipeFiles('folder', 'tok');
    expect(files.map((f) => f.id)).toEqual(['1', '2']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [second] = fetchMock.mock.calls[1] ?? [];
    expect(
      new URL(
        second instanceof Request ? second.url : String(second),
      ).searchParams.get('pageToken'),
    ).toBe('next-1');
  });

  it('keeps only .cook files', async () => {
    pages({
      files: [
        { id: '1', name: 'A.cook' },
        { id: '2', name: 'notes.txt' },
        { id: '3', name: 'B.COOK' },
      ],
    });
    const files = await listRecipeFiles('folder', 'tok');
    expect(files.map((f) => f.id)).toEqual(['1', '3']);
  });

  it('gives up after a sane number of pages rather than looping forever', async () => {
    const fetchMock = jest.fn(async () =>
      Response.json(
        { files: [], nextPageToken: 'again' },
        {
          status: 200,
        },
      ),
    );
    globalThis.fetch = fetchMock;
    const files = await listRecipeFiles('folder', 'tok');
    expect(files).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(20);
  });
});

describe('createRecipeFile', () => {
  it('uploads with a boundary the recipe text cannot contain', async () => {
    const fetchMock = respond(200, '{"id":"x","name":"A.cook"}');
    await createRecipeFile(
      'folder',
      'A',
      'text with --chowdown-boundary in it',
      'tok',
    );
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const type = new Headers(init?.headers).get('Content-Type') ?? '';
    const boundary = BOUNDARY.exec(type)![1]!;
    expect(boundary).not.toBe('chowdown-boundary');
    const body = typeof init?.body === 'string' ? init.body : '';
    expect(body.split(`--${boundary}`)).toHaveLength(4);
  });
});

describe('isDriveFileId', () => {
  it('accepts the characters Drive ids are made of', () => {
    expect(isDriveFileId('1AbC_-xyz9')).toBe(true);
  });

  it.each(['', 'a b', "a'b", 'a/b', 'a.cook', '../x'])(
    'refuses anything that could change a query (%j)',
    (id) => {
      expect(isDriveFileId(id)).toBe(false);
    },
  );
});
