import { describe, expect, it } from '@jest/globals';

import { DriveClient, isDriveFileId } from '@/domain/pure/drive/api';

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

const json = (body: unknown): Response => Response.json(body);
const NOT_AN_ID = /Drive file id/u;
const PAGES = /pages/u;

describe('DriveClient', () => {
  it('escapes quotes and backslashes in a folder name', async () => {
    const urls: string[] = [];
    const client = new DriveClient('t', async (input) => {
      urls.push(input instanceof Request ? input.url : input.toString());
      return json({ files: [{ id: 'f1', name: 'x' }] });
    });
    await client.ensureFolder(String.raw`Mum's \ recipes`);
    expect(new URL(urls[0] ?? '').searchParams.get('q')).toContain(
      String.raw`name='Mum\'s \\ recipes'`,
    );
  });

  it('refuses a listing longer than the page limit instead of cutting it short', async () => {
    const client = new DriveClient('t', async () =>
      json({ files: [], nextPageToken: 'more' }),
    );
    await expect(client.listFiles('folder1')).rejects.toThrow(PAGES);
  });

  it('reads every page up to the limit', async () => {
    const tokens = ['a', 'b', undefined];
    const client = new DriveClient('t', async () =>
      json({
        files: [{ id: `f${tokens.length}`, name: 'n' }],
        nextPageToken: tokens.shift(),
      }),
    );
    expect(await client.listFiles('folder1')).toHaveLength(3);
  });

  it.each([
    ['getContent', async (c: DriveClient) => c.getContent("a'b")],
    [
      'updateContent',
      async (c: DriveClient) => c.updateContent('../x', 'body'),
    ],
    ['trashFile', async (c: DriveClient) => c.trashFile('a b')],
  ])('%s refuses an id that is not a Drive file id', async (_name, call) => {
    let calls = 0;
    const client = new DriveClient('t', async () => {
      calls += 1;
      return json({});
    });
    await expect(call(client)).rejects.toThrow(NOT_AN_ID);
    expect(calls).toBe(0);
  });
});
