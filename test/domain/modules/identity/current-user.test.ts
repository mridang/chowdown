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
import { SESSION_COOKIE_NAME } from './session-fixture';
import { fakeHeaders, jar } from './auth-test-kit';
import type { World } from '../../../app/api/world';

const tracing = installFakeTracing();

// eslint-disable-next-line tslop/no-module-mocking -- next/headers needs a request scope that only the Next runtime provides; the source reads it by import
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { services } = await import('@/domain/services');
const getCurrentUser = async () => services().identity.getCurrentUser();
const getLiveSessionUid = async () => services().identity.getLiveSessionUid();
const getSession = async () => services().identity.getSession();
const getSessionUid = async () => services().identity.getSessionUid();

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
