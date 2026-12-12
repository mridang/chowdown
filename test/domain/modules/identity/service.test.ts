import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { installFakeTracing } from '../../../fixtures/observability/fake-tracing';
import { openWorld, signIn } from '../../../app/api/world';
import { SESSION_COOKIE_NAME } from '../../../fixtures/session-fixture';
import { appRequest, fakeHeaders, jar } from '../../../fixtures/auth-test-kit';
import type { World } from '../../../app/api/world';

const tracing = installFakeTracing();

// eslint-disable-next-line tslop/no-module-mocking -- next/headers needs a request scope that only the Next runtime provides; the source reads it by import
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { services } = await import('@/domain/services');

const getCurrentUser = async () => services().identity.getCurrentUser();
const getLiveSessionUid = async () => services().identity.getLiveSessionUid();
const getSession = async () => services().identity.getSession();
const getSessionUid = async () => services().identity.getSessionUid();

describe('with a signed-in world', () => {
  let world: World;

  beforeEach(() => {
    world = openWorld();
    for (const key of Object.keys(tracing.attributes)) {
      delete tracing.attributes[key];
    }
  });

  afterEach(async () => {
    await world.close();
  });

  describe('getSession', () => {
    it('puts only the internal user number and the method on the error context', async () => {
      await signIn(world, { id: 9 });
      await getSession();
      expect(tracing.attributes).toEqual({
        'user.id': 9,
        'auth.method': 'session',
      });
    });

    it('puts nothing on it when there is no session', async () => {
      await getSession();
      expect(tracing.attributes).toEqual({});
    });

    it('is the claims of the signed-in person, with the epoch the database holds', async () => {
      await signIn(world, { id: 2, epoch: 3, email: 'ada@b.com' });
      const session = await getSession();
      expect(session).toMatchObject({ uid: 2, email: 'ada@b.com', ep: 3 });
      expect(session?.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    });

    it('is null for a tampered cookie', async () => {
      await signIn(world, { id: 1 });
      jar.set(SESSION_COOKIE_NAME, 'tampered.value');
      expect(await getSession()).toBeNull();
    });
  });

  describe('getCurrentUser', () => {
    it('is null without a cookie', async () => {
      expect(await getCurrentUser()).toBeNull();
    });

    it('is the person the session names', async () => {
      await signIn(world, { id: 1, email: 'ada@b.com' });
      const current = await getCurrentUser();
      expect(current?.email).toBe('ada@b.com');
    });

    it('is null once the session has been deleted (ended on any device)', async () => {
      await signIn(world, { id: 1 });
      world.raw.prepare('DELETE FROM session').run();
      expect(await getCurrentUser()).toBeNull();
    });

    it('is null when the account row has gone', async () => {
      await signIn(world, { id: 1 });
      world.raw.prepare('DELETE FROM users').run();
      expect(await getCurrentUser()).toBeNull();
    });
  });

  describe('getSessionUid and getLiveSessionUid', () => {
    it('are the signed-in id, and null without a session', async () => {
      expect(await getSessionUid()).toBeNull();
      expect(await getLiveSessionUid()).toBeNull();
      await signIn(world, { id: 4 });
      expect(await getSessionUid()).toBe(4);
      expect(await getLiveSessionUid()).toBe(4);
    });
  });

  describe('IdentityService.requireSignedIn', () => {
    it('gives the signed-in person', async () => {
      await signIn(world, { id: 1 });
      const caller = await services().identity.requireSignedIn(
        appRequest('DELETE', '/x'),
      );
      expect(caller.ok && caller.user.id).toBe(1);
    });

    it('answers 401 with a problem document when nobody is signed in', async () => {
      const caller = await services().identity.requireSignedIn(
        appRequest('DELETE', '/x'),
      );
      expect(caller.ok).toBe(false);
      expect(!caller.ok && caller.refusal).toMatchObject({
        status: 401,
        type: '/problems/unauthorized',
        detail: 'Sign in first.',
      });
    });

    it('answers 401 once the session has been ended', async () => {
      await signIn(world, { id: 2 });
      world.raw.prepare('DELETE FROM session').run();
      const caller = await services().identity.requireSignedIn(
        appRequest('DELETE', '/x'),
      );
      expect(caller.ok).toBe(false);
    });

    it('answers 403 first for a request from another site', async () => {
      await signIn(world, { id: 1 });
      const caller = await services().identity.requireSignedIn(
        appRequest('DELETE', '/x', {
          headers: { 'sec-fetch-site': 'cross-site' },
        }),
      );
      expect(!caller.ok && caller.refusal.status).toBe(403);
    });
  });

  describe('IdentityService.forwardToAuth', () => {
    it('answers from the sign-in server under the auth base path', async () => {
      const answer = await services().identity.forwardToAuth(
        new Request('https://app.test/legacy/ok?x=1'),
        '/ok',
      );
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ ok: true });
    });

    it('forwards the method of the request, so a POST to a GET-only path is refused', async () => {
      const answer = await services().identity.forwardToAuth(
        new Request('https://app.test/legacy/ok', { method: 'POST' }),
        '/ok',
      );
      expect(answer.status).toBe(404);
    });

    it('returns what the sign-in server answers, including its refusals', async () => {
      const answer = await services().identity.forwardToAuth(
        new Request('https://app.test/legacy/nothing'),
        '/nothing-here',
      );
      expect(answer.status).toBe(404);
    });
  });
});
