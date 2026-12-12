import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { z } from 'zod';
import { generateKeyBase64, encryptSecret } from '@/domain/pure/crypto';
import { DriveNotConnectedError } from '@/domain/pure/drive/access';
import {
  ACCESS_TOKEN_MAX_AGE_SECONDS,
  AccessTokenCache,
  DriveService,
} from '@/domain/modules/drive';
import type { MintedToken } from '@/domain/modules/drive';

const TOKEN_REFRESH_FAILED = /Token refresh failed: unexpected response/u;
const INVALID_GRANT = /invalid_grant/u;

const tokenKey = generateKeyBase64();
const clearRefreshToken =
  jest.fn<(userId: number, onlyIf?: string) => Promise<void>>();
const drive = new DriveService(
  { setRecipesFolderId: async () => {}, clearRefreshToken },
  {
    tokenKey: () => tokenKey,
    clientId: () => 'id',
    clientSecret: () => 'secret',
  },
  new AccessTokenCache(),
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
  jest.restoreAllMocks();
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

  it('fails after a sane number of pages rather than looping forever or returning a cut list', async () => {
    const fetchMock = jest.fn(async () =>
      Response.json(
        { files: [], nextPageToken: 'again' },
        {
          status: 200,
        },
      ),
    );
    globalThis.fetch = fetchMock;
    await expect(listRecipeFiles('folder', 'tok')).rejects.toThrow('pages');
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

/** Answer the next `fetch` with a JSON body (or a failure status) and report the request. */
function answerWith(body: unknown, status = 200) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json(body, { status }));
}

describe('refreshAccessToken', () => {
  const params = {
    refreshToken: 'rt',
    clientId: 'client-id',
    clientSecret: 'client-secret',
  };

  it('posts the refresh token and returns the new access token', async () => {
    const fetchSpy = answerWith({ access_token: 'new', expires_in: 3599 });
    await expect(drive.refreshAccessToken(params)).resolves.toEqual({
      access_token: 'new',
      expires_in: 3599,
    });
    const form = z
      .instanceof(URLSearchParams)
      .parse(fetchSpy.mock.calls[0]?.[1]?.body);
    expect(form.get('grant_type')).toBe('refresh_token');
    expect(form.get('refresh_token')).toBe('rt');
  });

  it('keeps invalid_grant in the message so the login can be recognised as revoked', async () => {
    answerWith({ error: 'invalid_grant' }, 400);
    await expect(drive.refreshAccessToken(params)).rejects.toThrow(
      INVALID_GRANT,
    );
  });

  it('throws when the answer is not a token', async () => {
    answerWith({ access_token: 5, expires_in: 'soon' });
    await expect(drive.refreshAccessToken(params)).rejects.toThrow(
      TOKEN_REFRESH_FAILED,
    );
  });
});

describe('revokeToken', () => {
  it('posts the token to the revocation endpoint', async () => {
    const fetchSpy = answerWith({});
    await drive.revokeToken('the-token');
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('https://oauth2.googleapis.com/revoke');
    expect(init?.method).toBe('POST');
    expect(z.instanceof(URLSearchParams).parse(init?.body).get('token')).toBe(
      'the-token',
    );
  });

  it('throws when Google refuses', async () => {
    answerWith({}, 400);
    await expect(drive.revokeToken('t')).rejects.toThrow('400');
  });
});

describe('mintAccessToken', () => {
  /** A stored login that unseals with the test key. */
  async function sealed() {
    return encryptSecret('refresh-token', tokenKey);
  }

  it('trades a working login for an access token', async () => {
    clearRefreshToken.mockClear();
    answerWith({ access_token: 'access-token', expires_in: 3599 });
    expect(await drive.mintAccessToken(1, await sealed())).toEqual({
      access_token: 'access-token',
      expires_in: 3599,
    });
    expect(clearRefreshToken).not.toHaveBeenCalled();
  });

  it('says Drive is not connected when there is no stored login', async () => {
    clearRefreshToken.mockClear();
    await expect(drive.mintAccessToken(1, null)).rejects.toThrow(
      DriveNotConnectedError,
    );
    expect(clearRefreshToken).not.toHaveBeenCalled();
  });

  it('forgets a login Google has revoked, once, and says Drive is not connected', async () => {
    clearRefreshToken.mockClear();
    const stored = await sealed();
    answerWith({ error: 'invalid_grant' }, 400);
    await expect(drive.mintAccessToken(1, stored)).rejects.toThrow(
      DriveNotConnectedError,
    );
    expect(clearRefreshToken).toHaveBeenCalledTimes(1);
    expect(clearRefreshToken).toHaveBeenCalledWith(1, stored);
  });

  it('does not forget a login over our own misconfiguration', async () => {
    clearRefreshToken.mockClear();
    answerWith({ error: 'invalid_client' }, 401);
    await expect(drive.mintAccessToken(1, await sealed())).rejects.toThrow(
      'invalid_client',
    );
    expect(clearRefreshToken).not.toHaveBeenCalled();
  });

  it('rethrows a network failure without forgetting anything', async () => {
    clearRefreshToken.mockClear();
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new TypeError('fetch failed'));
    await expect(drive.mintAccessToken(1, await sealed())).rejects.toThrow(
      'fetch failed',
    );
    expect(clearRefreshToken).not.toHaveBeenCalled();
  });

  it('treats a login that cannot be unsealed as unusable, but never wipes it', async () => {
    clearRefreshToken.mockClear();
    await expect(drive.mintAccessToken(1, 'garbage')).rejects.toThrow(
      DriveNotConnectedError,
    );
    expect(clearRefreshToken).not.toHaveBeenCalled();
  });
});

/** A clock the test can move, in epoch milliseconds. */
function clock(start = 1_000_000) {
  const state = { now: start };
  return {
    now: () => state.now,
    advanceSeconds: (seconds: number) => {
      state.now += seconds * 1000;
    },
  };
}

/** A mint that hands out `t1`, `t2`, … each valid for `expiresIn` seconds. */
function minter(expiresIn = 3599) {
  const counter = { n: 0 };
  return jest.fn(async (): Promise<MintedToken> => {
    counter.n += 1;
    return { access_token: `t${counter.n}`, expires_in: expiresIn };
  });
}

describe('accessTokenKey', () => {
  it('tells apart people and the logins they hold', () => {
    const key = AccessTokenCache.keyFor(1, 'a');
    expect(key).not.toBe(AccessTokenCache.keyFor(2, 'a'));
    expect(key).not.toBe(AccessTokenCache.keyFor(1, 'b'));
  });
});

describe('createAccessTokenCache', () => {
  it('mints once and reuses the token while it is fresh', async () => {
    const time = clock();
    const cache = new AccessTokenCache({ now: time.now });
    const mint = minter();
    expect(await cache.resolve('k', mint)).toBe('t1');
    time.advanceSeconds(600);
    expect(await cache.resolve('k', mint)).toBe('t1');
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('mints again once the reuse window has passed', async () => {
    const time = clock();
    const cache = new AccessTokenCache({ now: time.now });
    const mint = minter();
    await cache.resolve('k', mint);
    time.advanceSeconds(ACCESS_TOKEN_MAX_AGE_SECONDS + 1);
    expect(await cache.resolve('k', mint)).toBe('t2');
  });

  it('stops reusing a token five minutes before Google says it expires', async () => {
    const time = clock();
    const cache = new AccessTokenCache({ now: time.now });
    const mint = minter(600);
    await cache.resolve('k', mint);
    time.advanceSeconds(299);
    expect(await cache.resolve('k', mint)).toBe('t1');
    time.advanceSeconds(2);
    expect(await cache.resolve('k', mint)).toBe('t2');
  });

  it('never gives one key the token minted for another', async () => {
    const cache = new AccessTokenCache();
    const mint = minter();
    expect(await cache.resolve(AccessTokenCache.keyFor(1, 's'), mint)).toBe(
      't1',
    );
    expect(await cache.resolve(AccessTokenCache.keyFor(2, 's'), mint)).toBe(
      't2',
    );
    expect(await cache.resolve(AccessTokenCache.keyFor(1, 's2'), mint)).toBe(
      't3',
    );
  });

  it('shares one mint between callers that ask while it is in flight', async () => {
    const cache = new AccessTokenCache();
    const mint = minter();
    const tokens = await Promise.all([
      cache.resolve('k', mint),
      cache.resolve('k', mint),
      cache.resolve('k', mint),
    ]);
    expect(tokens).toEqual(['t1', 't1', 't1']);
    expect(mint).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed mint', async () => {
    const cache = new AccessTokenCache();
    const mint = jest
      .fn<() => Promise<MintedToken>>()
      .mockRejectedValueOnce(new Error('google down'))
      .mockResolvedValueOnce({ access_token: 'ok', expires_in: 3599 });
    const failure = cache.resolve('k', mint);
    await expect(failure).rejects.toThrow('google down');
    expect(await cache.resolve('k', mint)).toBe('ok');
  });

  it('forgets every token of one person and leaves the others', async () => {
    const cache = new AccessTokenCache();
    const mint = minter();
    await cache.resolve(AccessTokenCache.keyFor(1, 'a'), mint);
    await cache.resolve(AccessTokenCache.keyFor(10, 'a'), mint);
    cache.forgetUser(1);
    expect(await cache.resolve(AccessTokenCache.keyFor(1, 'a'), mint)).toBe(
      't3',
    );
    // 10 starts with "1" but is another person.
    expect(await cache.resolve(AccessTokenCache.keyFor(10, 'a'), mint)).toBe(
      't2',
    );
  });

  it('drops the oldest entry when it holds more than its bound', async () => {
    const cache = new AccessTokenCache({ maxEntries: 2 });
    const mint = minter();
    await cache.resolve('a', mint);
    await cache.resolve('b', mint);
    await cache.resolve('c', mint);
    expect(mint).toHaveBeenCalledTimes(3);
    expect(await cache.resolve('b', mint)).toBe('t2');
    expect(await cache.resolve('c', mint)).toBe('t3');
    expect(mint).toHaveBeenCalledTimes(3);
    expect(await cache.resolve('a', mint)).toBe('t4');
    expect(mint).toHaveBeenCalledTimes(4);
  });
});
