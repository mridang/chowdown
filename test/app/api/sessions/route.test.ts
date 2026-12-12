import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { SESSION_COOKIE } from '@/domain/modules/identity/app';
import {
  SESSION_COOKIE_NAME,
  signedSessionFor,
} from '../../../domain/modules/identity/session-fixture';
import {
  appRequest,
  fakeHeaders,
  jar,
} from '../../../domain/modules/identity/auth-test-kit';
import { openWorld, signIn } from '../world';
import type { World } from '../world';

// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { DELETE } = await import('@/app/api/sessions/route');
const { services } = await import('@/domain/services');
const getCurrentUser = async () => services().identity.getCurrentUser();

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

/** The number of Better Auth sessions the sign-in user with this id has. */
function sessionsOf(authId: string): number {
  return Number(
    world.raw
      .prepare('SELECT COUNT(*) AS n FROM session WHERE user_id = ?')
      .get(authId)?.['n'],
  );
}

describe('DELETE /api/sessions', () => {
  it('answers 401 with a problem when nobody is signed in', async () => {
    const res = await DELETE(appRequest('DELETE', '/api/sessions'));
    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
  });

  it('answers 403 for a request from another site, and ends nothing', async () => {
    await signIn(world, { id: 1 });
    const res = await DELETE(
      appRequest('DELETE', '/api/sessions', {
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
    );
    expect(res.status).toBe(403);
    expect(sessionsOf('auth-1')).toBe(1);
  });

  it('ends every session of the person, clears this cookie and answers 204', async () => {
    await signIn(world, { id: 1 });
    await signedSessionFor(world.raw, 1);
    const res = await DELETE(appRequest('DELETE', '/api/sessions'));
    expect(res.status).toBe(204);
    expect(sessionsOf('auth-1')).toBe(0);
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
  });

  it('ends the session of another device too: its cookie stops working', async () => {
    await signIn(world, { id: 1 });
    const otherDevice = await signedSessionFor(world.raw, 1);
    await DELETE(appRequest('DELETE', '/api/sessions'));
    jar.set(SESSION_COOKIE_NAME, otherDevice);
    expect(await getCurrentUser()).toBeNull();
  });

  it("leaves other people's sessions alone", async () => {
    await signIn(world, { id: 2 });
    await signIn(world, { id: 1 });
    await DELETE(appRequest('DELETE', '/api/sessions'));
    expect(sessionsOf('auth-2')).toBe(1);
  });

  it('lets the person sign in again afterwards', async () => {
    await signIn(world, { id: 1 });
    await DELETE(appRequest('DELETE', '/api/sessions'));
    jar.set(SESSION_COOKIE_NAME, await signedSessionFor(world.raw, 1));
    expect(await getCurrentUser()).not.toBeNull();
  });

  it('answers 401 for a session that had already been ended', async () => {
    await signIn(world, { id: 1 });
    world.raw.prepare('DELETE FROM session').run();
    const res = await DELETE(appRequest('DELETE', '/api/sessions'));
    expect(res.status).toBe(401);
  });
});
