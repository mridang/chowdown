import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { SIGN_IN_FAILED_PATH } from '@/domain/modules/identity/app';
import { DRIVE_SCOPE } from '@/domain/modules/drive/oauth';
import { decryptSecret } from '@/domain/pure/crypto';
import { installFakeTracing } from '../../fixtures/observability/fake-tracing';
import { ORIGIN, nextRequest, openWorld, signIn } from '../api/world';
import { fakeEnv } from '../../fixtures/env';
import {
  SESSION_COOKIE_NAME,
  signedSessionFor,
} from '../../domain/modules/identity/session-fixture';
import { answerFetch } from '../../domain/modules/identity/auth-test-kit';
import type { World } from '../api/world';
import type { NextResponse } from 'next/server';

const tracing = installFakeTracing();
const { completeDriveConnect } = await import('@/app/_auth/drive-callback');

let world: World;

beforeEach(() => {
  world = openWorld();
  tracing.reset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => world.close());

const DRIVE_URL = 'https://www.googleapis.com/drive/v3/files';

const json = (value: unknown, status = 200) => Response.json(value, { status });

/** Every cookie the flow set on the response, by name. */
const cookiesOf = (res: NextResponse) =>
  Object.fromEntries(res.cookies.getAll().map((c) => [c.name, c.value]));

const where = (res: Response) => res.headers.get('location');

/** The browser's cookies for a person signed in through Better Auth. */
async function cookiesFor(id = 1): Promise<Record<string, string>> {
  return { [SESSION_COOKIE_NAME]: await signedSessionFor(world.raw, id) };
}

/** The Drive API, making a folder called `new-folder` when asked to. */
const driveAnswers = () =>
  answerFetch({
    [DRIVE_URL]: (init) =>
      init?.method === 'POST'
        ? json({ id: 'new-folder' })
        : json({ files: [] }),
  });

/**
 * Finish a Drive round trip for `sub`, with or without the Drive permission and
 * a refresh token, from a browser holding `cookies`.
 */
async function connect(
  cookies: Record<string, string> = {},
  options: {
    sub?: string;
    scope?: string;
    refresh?: boolean;
    returnTo?: string;
  } = {},
) {
  return completeDriveConnect(
    {
      request: nextRequest('/auth/callback', cookies),
      env: fakeEnv(world.env),
      origin: ORIGIN,
      returnTo: options.returnTo,
    },
    { sub: options.sub ?? 'sub-1' },
    {
      access_token: 'at',
      expires_in: 3599,
      scope: options.scope ?? `openid ${DRIVE_SCOPE}`,
      ...(options.refresh === false
        ? {}
        : { refresh_token: 'the-refresh-token' }),
    },
  );
}

/** The stored refresh token, sealed, or null when there is none. */
function sealedToken(): string | null {
  const row = world.raw
    .prepare('SELECT refresh_token_enc AS t FROM users')
    .get();
  const value = row?.['t'];
  return typeof value === 'string' ? value : null;
}

describe('completeDriveConnect — error context', () => {
  it('names the person once they are known', async () => {
    await signIn(world);
    driveAnswers();
    await connect(await cookiesFor(1));
    expect(tracing.attributes).toEqual({
      'user.id': 1,
      'auth.method': 'session',
    });
  });

  it('says no_session for someone who is not signed in, with no user', async () => {
    driveAnswers();
    await connect();
    expect(tracing.attributes).toEqual({ 'auth.failure': 'no_session' });
  });

  it('says why a grant was turned away', async () => {
    await signIn(world);
    driveAnswers();
    const cookies = await cookiesFor(1);
    await connect(cookies, { scope: 'openid' });
    expect(tracing.attributes['auth.failure']).toBe('drive_not_granted');
    await connect(cookies, { refresh: false });
    expect(tracing.attributes['auth.failure']).toBe('drive_rejected');
  });
});

describe('completeDriveConnect', () => {
  it('seals the refresh token and makes the folder, then goes back to the app', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1));
    expect(where(res)).toBe(`${ORIGIN}/app`);
    const row = world.raw
      .prepare(
        'SELECT refresh_token_enc AS t, recipes_folder_id AS f FROM users',
      )
      .get();
    expect(row?.['f']).toBe('new-folder');
    expect(row?.['t']).not.toContain('the-refresh-token');
    expect(
      await decryptSecret(
        String(row?.['t']),
        String(world.env['TOKEN_ENCRYPTION_KEY']),
      ),
    ).toBe('the-refresh-token');
  });

  it('sets no session cookie, since the session is Better Auth’s', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1));
    expect(cookiesOf(res)[SESSION_COOKIE_NAME]).toBeUndefined();
  });

  it('lands on the returnTo the trip began with', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1), {
      returnTo: '/recipe/abc',
    });
    expect(where(res)).toBe(`${ORIGIN}/recipe/abc`);
  });

  it('reuses the folder it already knows', async () => {
    await signIn(world);
    world.raw
      .prepare("UPDATE users SET recipes_folder_id = 'old-folder'")
      .run();
    const requested = driveAnswers();
    await connect(await cookiesFor(1));
    expect(requested.filter((r) => r.includes('/drive/v3/files'))).toEqual([]);
    expect(
      world.raw.prepare('SELECT recipes_folder_id AS f FROM users').get(),
    ).toEqual({ f: 'old-folder' });
  });

  it('accepts the Google account of a person who signed up through Better Auth', async () => {
    await signIn(world);
    world.raw.prepare('UPDATE users SET google_sub = NULL').run();
    driveAnswers();
    const res = await connect(await cookiesFor(1));
    expect(where(res)).toBe(`${ORIGIN}/app`);
    expect(sealedToken()).not.toBeNull();
  });

  it('refuses a different Google account than the one signed in, and stores nothing', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1), { sub: 'someone-else' });
    expect(where(res)).toBe(`${ORIGIN}/app?drive=error`);
    expect(sealedToken()).toBeNull();
  });

  it('answers denied when the Drive permission was unticked', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1), { scope: 'openid' });
    expect(where(res)).toBe(`${ORIGIN}/app?drive=denied`);
    expect(sealedToken()).toBeNull();
  });

  it('answers an error when Google sent no refresh token', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1), { refresh: false });
    expect(where(res)).toBe(`${ORIGIN}/app?drive=error`);
  });

  it('sends someone who is not signed in to sign in instead', async () => {
    driveAnswers();
    const res = await connect();
    expect(where(res)).toBe(`${ORIGIN}${SIGN_IN_FAILED_PATH}`);
    expect(world.raw.prepare('SELECT count(*) AS n FROM users').get()).toEqual({
      n: 0,
    });
  });

  it('will not attach Drive to the account of a session that was ended', async () => {
    await signIn(world);
    const cookies = await cookiesFor(1);
    world.raw.prepare('DELETE FROM session').run();
    driveAnswers();
    const res = await connect(cookies);
    expect(where(res)).toBe(`${ORIGIN}${SIGN_IN_FAILED_PATH}`);
    expect(sealedToken()).toBeNull();
  });

  it('clears the one-time cookies once the trip is over', async () => {
    await signIn(world);
    driveAnswers();
    const res = await connect(await cookiesFor(1));
    expect(res.headers.get('set-cookie')).toContain('_oauth_state=;');
  });
});
