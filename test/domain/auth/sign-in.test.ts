import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { GOOGLE_CALLBACK_PATH, SIGN_IN_FAILED_PATH } from '@/domain/auth/app';
import { googleRedirectUri } from '@/domain/auth/better-auth';
import { SITE_URL } from '@/domain/site';
import { openWorld } from '../../app/api/world';
import { fakeHeaders, jar, appRequest } from './auth-test-kit';
import {
  insertUser,
  signedSessionFor,
  SESSION_COOKIE_NAME,
} from './session-fixture';
import type { World } from '../../app/api/world';

// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { callbackRequest, finishSignIn, missingSignInSettings, startSignIn } =
  await import('@/domain/auth/sign-in');

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => {
  await world.close();
});

describe('googleRedirectUri', () => {
  it('is the one callback path the app serves, on the site', () => {
    expect(googleRedirectUri(SITE_URL)).toBe(
      `${SITE_URL}${GOOGLE_CALLBACK_PATH}`,
    );
    expect(GOOGLE_CALLBACK_PATH).toBe('/auth/callback');
  });
});

describe('missingSignInSettings', () => {
  it('names each sign-in setting that is not set, and never a value', () => {
    expect(
      missingSignInSettings({
        GOOGLE_OAUTH_CLIENT_ID: 'id',
        GOOGLE_OAUTH_CLIENT_SECRET: '',
      } as unknown as CloudflareEnv),
    ).toEqual(['GOOGLE_OAUTH_CLIENT_SECRET', 'SESSION_SECRET']);
  });

  it('is empty when all of them are set', () => {
    expect(
      missingSignInSettings({
        GOOGLE_OAUTH_CLIENT_ID: 'id',
        GOOGLE_OAUTH_CLIENT_SECRET: 'secret',
        SESSION_SECRET: 'session',
      } as unknown as CloudflareEnv),
    ).toEqual([]);
  });
});

describe('callbackRequest', () => {
  it('maps Google’s callback onto Better Auth’s Google callback, keeping the query', async () => {
    const mapped = callbackRequest(
      new Request(`${SITE_URL}${GOOGLE_CALLBACK_PATH}?code=c&state=s`),
    );
    expect(new URL(mapped.url).pathname).toBe('/api/auth/callback/google');
    expect(new URL(mapped.url).search).toBe('?code=c&state=s');
  });
});

describe('startSignIn', () => {
  it('redirects to Google with the registered callback address', async () => {
    const res = await startSignIn(appRequest('GET', '/auth/login'));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('redirect_uri')).toBe(
      `${SITE_URL}${GOOGLE_CALLBACK_PATH}`,
    );
  });

  it('refuses with a problem naming the missing settings, and no value', async () => {
    const installed = Reflect.get(
      globalThis,
      Symbol.for('__cloudflare-context__'),
    ) as { env: Record<string, unknown> };
    const saved = installed.env['GOOGLE_OAUTH_CLIENT_ID'];
    installed.env['GOOGLE_OAUTH_CLIENT_ID'] = '';
    try {
      const res = await startSignIn(appRequest('GET', '/auth/login'));
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({
        type: '/problems/not-configured',
        detail:
          'Sign-in is not set up on this server. Missing: GOOGLE_OAUTH_CLIENT_ID.',
      });
    } finally {
      installed.env['GOOGLE_OAUTH_CLIENT_ID'] = saved;
    }
  });
});

describe('finishSignIn', () => {
  it('refreshes the person’s profile from the session the sign-in made', async () => {
    insertUser(world.raw, { id: 5, email: 'old@b.com' });
    const cookie = await signedSessionFor(world.raw, 5, 'new@b.com');
    const answer = new Response(null, {
      headers: { 'set-cookie': `${SESSION_COOKIE_NAME}=${cookie}; Path=/` },
    });
    const same = await finishSignIn(answer, 'https://app.test');
    expect(same).toBe(answer);
    const row = world.raw.prepare('SELECT email FROM users WHERE id = 5').get();
    expect(row?.['email']).toBe('new@b.com');
  });

  it('sends Better Auth’s own error page to the app’s sign-in failure instead', async () => {
    const answer = new Response(null, {
      status: 302,
      headers: { location: `${SITE_URL}/api/auth/error?error=state_mismatch` },
    });
    const res = await finishSignIn(answer, 'https://app.test');
    expect(res.headers.get('location')).toBe(
      `https://app.test${SIGN_IN_FAILED_PATH}`,
    );
  });

  it('answers the sign-in unchanged when it made no session', async () => {
    const answer = new Response(null, { status: 302 });
    expect(await finishSignIn(answer, 'https://app.test')).toBe(answer);
    expect(jar.size).toBe(0);
  });
});
