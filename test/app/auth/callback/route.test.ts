import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import {
  GOOGLE_CALLBACK_PATH,
  SIGN_IN_FAILED_PATH,
  STATE_COOKIE,
} from '@/domain/modules/identity/app';
// eslint-disable-next-line unicorn/no-keyword-prefix -- the name is exported from its module and used by other modules
import { newState } from '@/domain/modules/identity';
import { SITE_URL } from '@/domain/pure/site';
import { answerFetch } from '../../../domain/modules/identity/auth-test-kit';
import { openWorld, nextRequest, ORIGIN } from '../../api/world';
import type { World } from '../../api/world';

const { GET } = await import('@/app/auth/callback/route');

let world: World;

beforeEach(() => {
  world = openWorld();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => world.close());

describe('GET /auth/callback', () => {
  it('finishes a Drive return from the one-time state it was started with', async () => {
    const state = newState('drive');
    const res = await GET(
      nextRequest(
        `${GOOGLE_CALLBACK_PATH}?state=${encodeURIComponent(state)}&error=access_denied`,
        { [STATE_COOKIE]: state },
      ),
    );
    expect(res.headers.get('location')).toBe(`${ORIGIN}/app?drive=denied`);
  });

  it('hands a sign-in to Better Auth’s Google callback, which refuses a state it did not issue', async () => {
    const res = await GET(
      nextRequest(`${GOOGLE_CALLBACK_PATH}?code=c&state=not-ours`, {}),
    );
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get('location')).toBe(`${ORIGIN}${SIGN_IN_FAILED_PATH}`);
  });

  it('does not call Google for a sign-in with no state at all', async () => {
    const requested = answerFetch({});
    const res = await GET(nextRequest(`${GOOGLE_CALLBACK_PATH}?code=c`, {}));
    expect(res.headers.get('location')).toBe(`${ORIGIN}${SIGN_IN_FAILED_PATH}`);
    expect(requested).toEqual([]);
  });

  it('keeps the registered callback address on the site', () => {
    expect(`${SITE_URL}${GOOGLE_CALLBACK_PATH}`).toBe(
      'https://chowdown.apps.mrida.ng/auth/callback',
    );
  });
});
