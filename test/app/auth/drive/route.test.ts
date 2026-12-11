import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { GOOGLE_CALLBACK_PATH } from '@/domain/modules/identity/app';
import { SESSION_COOKIE_NAME } from '../../../domain/modules/identity/session-fixture';
import {
  fakeHeaders,
  nextResponseOf,
} from '../../../domain/modules/identity/auth-test-kit';
import { installFakeTracing } from '../../../fixtures/observability/fake-tracing';
import { locationOf, nextRequest, openWorld, signIn } from '../../api/world';
import type { World } from '../../api/world';

const DRIVE = /^drive\./u;

const tracing = installFakeTracing();
// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { GET } = await import('@/app/auth/drive/route');

let world: World;

beforeEach(() => {
  world = openWorld();
  tracing.reset();
});

afterEach(async () => world.close());

describe('GET /auth/drive — error context', () => {
  it('names the flow and where the person is in it', async () => {
    await GET(nextRequest('/auth/drive'));
    expect(tracing.attributes).toMatchObject({
      'auth.provider': 'google',
      'auth.flow': 'drive',
      'auth.step': 'sign_in_required',
    });
    await signIn(world);
    await GET(nextRequest('/auth/drive'));
    expect(tracing.attributes['auth.step']).toBe('consent');
  });
});

describe('GET /auth/drive', () => {
  it('sends someone who is not signed in to sign in first, then straight back here', async () => {
    const res = await GET(nextRequest('/auth/drive?returnTo=%2Fconnect'));
    const login = locationOf(res);
    expect(login?.pathname).toBe('/auth/login');
    expect(login?.searchParams.get('returnTo')).toBe(
      '/auth/drive?returnTo=%2Fconnect',
    );
  });

  it('sends a signed-in person without Drive to Google for the Drive permission', async () => {
    await signIn(world, { email: 'ada@example.com' });
    const res = await GET(nextRequest('/auth/drive?returnTo=%2Fconnect'));
    const target = locationOf(res);
    expect(target?.host).toBe('accounts.google.com');
    expect(target?.searchParams.get('scope')).toContain('drive.file');
    expect(target?.searchParams.get('access_type')).toBe('offline');
    expect(target?.searchParams.get('login_hint')).toBe('ada@example.com');
    const state = target?.searchParams.get('state');
    expect(state).toMatch(DRIVE);
    expect(nextResponseOf(res).cookies.get('chowdown_oauth_state')?.value).toBe(
      state,
    );
    expect(target?.searchParams.get('redirect_uri')).toBe(
      `https://chowdown.test${GOOGLE_CALLBACK_PATH}`,
    );
    expect(nextResponseOf(res).cookies.get('chowdown_return_to')?.value).toBe(
      '/connect',
    );
  });

  it('does not go to Google again for someone already connected, and sets no cookie', async () => {
    await signIn(world, { drive: true });
    const res = await GET(nextRequest('/auth/drive?returnTo=%2Fconnect'));
    expect(locationOf(res)?.href).toBe('https://chowdown.test/connect');
    expect(
      nextResponseOf(res).cookies.get(SESSION_COOKIE_NAME),
    ).toBeUndefined();
  });

  it('goes to Google anyway with force=1, for a stored login that no longer works', async () => {
    await signIn(world, { drive: true });
    const res = await GET(nextRequest('/auth/drive?force=1'));
    expect(locationOf(res)?.host).toBe('accounts.google.com');
  });

  it('treats a session that was ended as signed out', async () => {
    await signIn(world);
    world.raw.prepare('DELETE FROM session').run();
    const res = await GET(nextRequest('/auth/drive'));
    expect(locationOf(res)?.pathname).toBe('/auth/login');
  });

  it('ignores a returnTo that leaves the site', async () => {
    await signIn(world);
    const res = await GET(
      nextRequest(
        `/auth/drive?returnTo=${encodeURIComponent('https://evil.example')}`,
      ),
    );
    expect(
      nextResponseOf(res).cookies.get('chowdown_return_to')?.value ?? '',
    ).toBe('');
  });
});
