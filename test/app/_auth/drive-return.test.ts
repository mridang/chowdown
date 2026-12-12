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
  RETURN_COOKIE,
  STATE_COOKIE,
} from '@/domain/modules/identity/app';
import { DRIVE_SCOPE } from '@/domain/modules/drive/oauth';
// eslint-disable-next-line unicorn/no-keyword-prefix -- the name is exported from its module and used by other modules
import { newState } from '@/domain/modules/identity';
import { installFakeTracing } from '../../fixtures/observability/fake-tracing';
import { ORIGIN, nextRequest, openWorld, signIn } from '../api/world';
import { answerFetch } from '../../domain/modules/identity/auth-test-kit';
import {
  SESSION_COOKIE_NAME,
  signedSessionFor,
} from '../../domain/modules/identity/session-fixture';
import type { World } from '../api/world';

const tracing = installFakeTracing();
const { finishDriveReturn, isDriveReturn } =
  await import('@/app/_auth/drive-return');

let world: World;

beforeEach(() => {
  world = openWorld();
  tracing.reset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => world.close());

const json = (value: unknown, status = 200) => Response.json(value, { status });

/** A callback from Google, with its query and the cookies the round trip left. */
function driveCallback(
  query: Record<string, string>,
  cookies: Record<string, string>,
) {
  const params = new URLSearchParams({ ...query });
  return nextRequest(`${GOOGLE_CALLBACK_PATH}?${params.toString()}`, cookies);
}

describe('isDriveReturn', () => {
  it('is true for a Drive state that matches the one-time cookie', () => {
    const state = newState('drive');
    expect(
      isDriveReturn(
        driveCallback({ state, code: 'c' }, { [STATE_COOKIE]: state }),
      ),
    ).toBe(true);
  });

  it('is false for a state that does not match the cookie', () => {
    const state = newState('drive');
    expect(
      isDriveReturn(
        driveCallback({ state }, { [STATE_COOKIE]: newState('drive') }),
      ),
    ).toBe(false);
  });

  it('is false when there is no cookie, as for a sign-in', () => {
    expect(isDriveReturn(driveCallback({ state: newState('drive') }, {}))).toBe(
      false,
    );
  });

  it('is false for a state made for some other ask', () => {
    const state = newState('other');
    expect(
      isDriveReturn(driveCallback({ state }, { [STATE_COOKIE]: state })),
    ).toBe(false);
  });
});

describe('finishDriveReturn', () => {
  it('sends a Drive round trip the person refused back with the denied flag', async () => {
    const state = newState('drive');
    const res = await finishDriveReturn(
      driveCallback(
        { state, error: 'access_denied' },
        { [STATE_COOKIE]: state },
      ),
    );
    expect(res.headers.get('location')).toBe(`${ORIGIN}/app?drive=denied`);
  });

  it('answers error when Google sent back no code and no reason', async () => {
    const state = newState('drive');
    const res = await finishDriveReturn(
      driveCallback({ state }, { [STATE_COOKIE]: state }),
    );
    expect(res.headers.get('location')).toBe(`${ORIGIN}/app?drive=error`);
    expect(tracing.attributes['auth.failure']).toBe('no_code');
  });

  it('answers error when the code cannot be exchanged', async () => {
    const state = newState('drive');
    answerFetch({
      'https://oauth2.googleapis.com/token': () =>
        json({ error: 'invalid_grant' }, 400),
    });
    const res = await finishDriveReturn(
      driveCallback({ state, code: 'bad' }, { [STATE_COOKIE]: state }),
    );
    expect(res.headers.get('location')).toBe(`${ORIGIN}/app?drive=error`);
    expect(tracing.attributes['auth.failure']).toBe('token_exchange_failed');
  });

  it('finishes the connect for the signed-in person, exchanging the code at the registered address', async () => {
    await signIn(world, { id: 1 });
    const cookie = await signedSessionFor(world.raw, 1);
    const state = newState('drive');
    let exchanged = '';
    answerFetch({
      'https://oauth2.googleapis.com/token': (init) => {
        exchanged =
          init?.body instanceof URLSearchParams ? init.body.toString() : '';
        return json({
          access_token: 'at',
          expires_in: 3599,
          refresh_token: 'rt',
          scope: `openid ${DRIVE_SCOPE}`,
        });
      },
      'https://openidconnect.googleapis.com/v1/userinfo': () =>
        json({ sub: 'sub-1', email: 'user1@example.com' }),
      'https://www.googleapis.com/drive/v3/files': (init) =>
        init?.method === 'POST' ? json({ id: 'folder' }) : json({ files: [] }),
    });
    const res = await finishDriveReturn(
      driveCallback(
        { state, code: 'good' },
        {
          [STATE_COOKIE]: state,
          [RETURN_COOKIE]: '/recipe/abc',
          [SESSION_COOKIE_NAME]: cookie,
        },
      ),
    );
    expect(res.headers.get('location')).toBe(`${ORIGIN}/recipe/abc`);
    expect(new URLSearchParams(exchanged).get('redirect_uri')).toBe(
      `${ORIGIN}${GOOGLE_CALLBACK_PATH}`,
    );
    expect(
      world.raw.prepare('SELECT recipes_folder_id AS f FROM users').get(),
    ).toEqual({ f: 'folder' });
  });
});
