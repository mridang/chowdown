import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { SESSION_COOKIE } from '@/domain/modules/identity/app';
import { fakeHeaders } from '../../../domain/modules/identity/auth-test-kit';
import { locationOf, nextRequest, openWorld, signIn } from '../../api/world';
import type { World } from '../../api/world';

// eslint-disable-next-line tslop/no-module-mocking -- next/headers is a framework module the code under test imports directly, and it only works inside a Next request
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { GET } = await import('@/app/auth/refresh/route');

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

describe('GET /auth/refresh', () => {
  it('sends someone who is not signed in to the home page', async () => {
    const res = await GET(nextRequest('/auth/refresh'));
    expect(locationOf(res)?.pathname).toBe('/');
  });

  it('clears the old session cookie of someone whose session has ended', async () => {
    await signIn(world);
    world.raw.prepare('DELETE FROM session').run();
    const res = await GET(nextRequest('/auth/refresh?returnTo=%2Fapp'));
    expect(locationOf(res)?.pathname).toBe('/');
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
  });

  it('sends a signed-in person on to the safe returnTo, and sets no cookie', async () => {
    await signIn(world, { drive: true });
    const res = await GET(nextRequest('/auth/refresh?returnTo=%2Frecipe%2Fx'));
    expect(locationOf(res)?.pathname).toBe('/recipe/x');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it.each([
    '',
    '?returnTo=https%3A%2F%2Fevil.example',
    '?returnTo=%2F%2Fevil.example',
  ])(
    'goes to /app when there is no returnTo, or an unsafe one (%j)',
    async (query) => {
      await signIn(world);
      const res = await GET(nextRequest(`/auth/refresh${query}`));
      expect(locationOf(res)?.href).toBe('https://chowdown.test/app');
    },
  );
});
