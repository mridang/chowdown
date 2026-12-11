import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { openWorld, signIn } from '../../../app/api/world';
import { appRequest, fakeHeaders } from './auth-test-kit';
import type { World } from '../../../app/api/world';

// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { crossSiteRefusal } = await import('@/domain/modules/identity');
const { services } = await import('@/domain/services');
const requireSignedIn = async (request: Request) =>
  services().identity.requireSignedIn(request);

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => {
  await world.close();
});

describe('crossSiteRefusal', () => {
  it('lets a request from our own pages through', () => {
    expect(
      crossSiteRefusal(
        appRequest('DELETE', '/x', {
          headers: { 'sec-fetch-site': 'same-origin' },
        }),
      ),
    ).toBeUndefined();
    expect(crossSiteRefusal(appRequest('DELETE', '/x'))).toBeUndefined();
  });

  it('refuses one from another site with a 403 problem document', async () => {
    const res = crossSiteRefusal(
      appRequest('DELETE', '/x', {
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
    );
    expect(res?.status).toBe(403);
    expect(res?.headers.get('content-type')).toBe('application/problem+json');
    expect(res?.headers.get('cache-control')).toBe('no-store');
    expect(await res?.json()).toEqual({
      type: '/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Cross-site requests are not allowed.',
    });
  });
});

describe('requireSignedIn', () => {
  it('gives the signed-in person', async () => {
    await signIn(world, { id: 1 });
    const caller = await requireSignedIn(appRequest('DELETE', '/x'));
    expect(caller.ok && caller.user.id).toBe(1);
  });

  it('answers 401 with a problem document when nobody is signed in', async () => {
    const caller = await requireSignedIn(appRequest('DELETE', '/x'));
    expect(caller.ok).toBe(false);
    if (!caller.ok) {
      expect(caller.response.status).toBe(401);
      expect(await caller.response.json()).toMatchObject({
        type: '/problems/unauthorized',
        detail: 'Sign in first.',
      });
    }
  });

  it('answers 401 once the session has been ended', async () => {
    await signIn(world, { id: 2 });
    world.raw.prepare('DELETE FROM session').run();
    const caller = await requireSignedIn(appRequest('DELETE', '/x'));
    expect(caller.ok).toBe(false);
  });

  it('answers 403 first for a request from another site', async () => {
    await signIn(world, { id: 1 });
    const caller = await requireSignedIn(
      appRequest('DELETE', '/x', {
        headers: { 'sec-fetch-site': 'cross-site' },
      }),
    );
    expect(!caller.ok && caller.response.status).toBe(403);
  });
});
