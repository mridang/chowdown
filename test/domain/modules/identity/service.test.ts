import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { NextResponse } from 'next/server';

import {
  AppAuthFactory,
  MAX_METADATA_BYTES,
  RETURN_COOKIE,
  RequestGuard,
  SIGN_IN_PURPOSE,
  STATE_COOKIE,
  SignInFlow,
  UserRepository,
} from '@/domain/modules/identity';
import { installFakeTracing } from '../../../fixtures/observability/fake-tracing';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import { migrationSql } from '../../../helpers/db/migrations';
import { openWorld, signIn } from '../../../app/api/world';
import { SESSION_COOKIE_NAME } from '../../../fixtures/session-fixture';
import { appRequest, fakeHeaders, jar } from '../../../fixtures/auth-test-kit';
import type { Database } from '@/lib/cloudflare';
import type { World } from '../../../app/api/world';

const tracing = installFakeTracing();

// eslint-disable-next-line tslop/no-module-mocking -- next/headers needs a request scope that only the Next runtime provides; the source reads it by import
jest.unstable_mockModule('next/headers', () => ({ headers: fakeHeaders }));

const { services } = await import('@/domain/services');

const flow = new SignInFlow();
const guard = new RequestGuard();

/** The factory over a database, as the composition root builds it. */
const factoryOver = (db: Database) =>
  new AppAuthFactory(new UserRepository(db));
const factory = () => factoryOver(sqliteDatabase().db);

const getCurrentUser = async () => services().identity.getCurrentUser();
const getLiveSessionUid = async () => services().identity.getLiveSessionUid();
const getSession = async () => services().identity.getSession();
const getSessionUid = async () => services().identity.getSessionUid();

describe('RequestGuard.crossSiteRefusal', () => {
  it('lets a request from our own pages through', () => {
    expect(
      guard.crossSiteRefusal(
        appRequest('DELETE', '/x', {
          headers: { 'sec-fetch-site': 'same-origin' },
        }),
      ),
    ).toBeUndefined();
    expect(guard.crossSiteRefusal(appRequest('DELETE', '/x'))).toBeUndefined();
  });

  it('refuses one from another site with a 403 problem document', async () => {
    const res = guard.crossSiteRefusal(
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

const ORIGIN = 'https://chowdown.example';
const headers = (h: Record<string, string>) => new Headers(h);

describe('RequestGuard.isSameOriginPost', () => {
  it('accepts a post the browser marks same-origin, even with Origin: null', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'same-origin', origin: 'null' }),
        ORIGIN,
      ),
    ).toBe(true);
  });

  it('refuses cross-site and same-site-but-different-origin posts', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'cross-site' }),
        ORIGIN,
      ),
    ).toBe(false);
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'same-site' }),
        ORIGIN,
      ),
    ).toBe(false);
  });

  it('trusts Sec-Fetch-Site over a forged-looking Origin', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'cross-site', origin: ORIGIN }),
        ORIGIN,
      ),
    ).toBe(false);
  });

  it('falls back to Origin when the browser sends no Sec-Fetch-Site', () => {
    expect(guard.isSameOriginPost(headers({ origin: ORIGIN }), ORIGIN)).toBe(
      true,
    );
    expect(
      guard.isSameOriginPost(
        headers({ origin: 'https://evil.example' }),
        ORIGIN,
      ),
    ).toBe(false);
    expect(guard.isSameOriginPost(headers({}), ORIGIN)).toBe(true);
  });
});
const start = (returnTo: string | undefined, secure = true) => {
  const response = NextResponse.next();
  flow.startCookies(response, { state: 'signin.abc', returnTo, secure });
  return response;
};

describe('SignInFlow.startCookies', () => {
  it('keeps the state in a short-lived, httpOnly, lax cookie', () => {
    expect(start('/app').cookies.get(STATE_COOKIE)).toMatchObject({
      value: 'signin.abc',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
      secure: true,
    });
  });

  it('remembers where to land afterwards with the same attributes', () => {
    expect(start('/recipes/add').cookies.get(RETURN_COOKIE)).toMatchObject({
      value: '/recipes/add',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 600,
    });
  });

  it('clears an earlier return path when there is none this time', () => {
    const cookie = start(undefined).cookies.get(RETURN_COOKIE);
    expect(cookie).toMatchObject({ value: '', expires: new Date(0) });
  });

  it('is not Secure over plain http (local development)', () => {
    expect(start('/app', false).cookies.get(STATE_COOKIE)?.secure).toBe(false);
  });
});

describe('SignInFlow.finish', () => {
  it('redirects to the path on this site', () => {
    const response = flow.finish('https://app.test', '/app');
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://app.test/app');
  });

  it('clears both one-time cookies', () => {
    const response = flow.finish('https://app.test', '/app');
    expect(response.cookies.get(STATE_COOKIE)).toMatchObject({
      value: '',
      expires: new Date(0),
    });
    expect(response.cookies.get(RETURN_COOKIE)).toMatchObject({
      value: '',
      expires: new Date(0),
    });
  });
});
/** A sample set of valid labels, as a caller would pass in (sign-in plus one extra). */
const PURPOSES = [SIGN_IN_PURPOSE, 'extra'];

describe('SignInFlow.freshState', () => {
  it.each(PURPOSES)(
    'names its purpose (%s) and is different every time',
    (purpose) => {
      const state = flow.freshState(purpose);
      expect(state).toMatch(
        new RegExp(String.raw`^${purpose}\.[0-9a-f-]{36}$`, 'u'),
      );
      expect(flow.freshState(purpose)).not.toBe(state);
    },
  );
});

describe('SignInFlow.purposeOf', () => {
  it.each(PURPOSES)('reads the purpose (%s) back out', (purpose) => {
    expect(flow.purposeOf(flow.freshState(purpose), PURPOSES)).toBe(purpose);
  });

  it('refuses anything that is not one of the valid labels', () => {
    expect(flow.purposeOf('', PURPOSES)).toBeUndefined();
    expect(flow.purposeOf(SIGN_IN_PURPOSE, PURPOSES)).toBeUndefined();
    expect(flow.purposeOf(`${SIGN_IN_PURPOSE}.`, PURPOSES)).toBeUndefined();
    expect(flow.purposeOf('admin.123', PURPOSES)).toBeUndefined();
    expect(
      flow.purposeOf('123e4567-e89b-12d3-a456-426614174000', PURPOSES),
    ).toBeUndefined();
  });
});

describe('SignInFlow.checkState', () => {
  it.each(PURPOSES)(
    'trusts a state that matches the cookie and names its purpose (%s)',
    (purpose) => {
      const state = flow.freshState(purpose);
      expect(flow.checkState(state, state, PURPOSES)).toEqual({
        ok: true,
        purpose,
      });
    },
  );

  it('stops when either side is missing', () => {
    const state = flow.freshState(SIGN_IN_PURPOSE);
    expect(flow.checkState(null, state, PURPOSES)).toEqual({
      ok: false,
    });
    expect(flow.checkState(state, undefined, PURPOSES)).toEqual({
      ok: false,
      claimed: SIGN_IN_PURPOSE,
    });
    expect(flow.checkState('', '', PURPOSES)).toEqual({
      ok: false,
    });
  });

  it('stops when the two differ, still reporting the label for the wording', () => {
    expect(
      flow.checkState(
        flow.freshState(SIGN_IN_PURPOSE),
        flow.freshState(SIGN_IN_PURPOSE),
        PURPOSES,
      ),
    ).toEqual({ ok: false, claimed: SIGN_IN_PURPOSE });
  });

  it('stops for a matching state that is not one of the valid labels', () => {
    expect(flow.checkState('admin.123', 'admin.123', PURPOSES)).toEqual({
      ok: false,
    });
  });
});
describe('SignInFlow.safeReturnPath', () => {
  it('allows a path on this site, with its query', () => {
    expect(flow.safeReturnPath('/oauth/authorize?client_id=x&state=y')).toBe(
      '/oauth/authorize?client_id=x&state=y',
    );
    expect(flow.safeReturnPath('/app')).toBe('/app');
  });

  it('refuses anything that could leave the site', () => {
    expect(flow.safeReturnPath('https://evil.example')).toBeUndefined();
    expect(flow.safeReturnPath('//evil.example')).toBeUndefined();
    expect(flow.safeReturnPath(String.raw`/\evil.example`)).toBeUndefined();
    // eslint-disable-next-line no-script-url -- the value is a javascript: URL on purpose, to prove it is refused
    expect(flow.safeReturnPath('javascript:alert(1)')).toBeUndefined();
  });

  it('refuses control characters and empty values', () => {
    expect(flow.safeReturnPath('/a\nb')).toBeUndefined();
    expect(flow.safeReturnPath('')).toBeUndefined();
    expect(flow.safeReturnPath(null)).toBeUndefined();

    expect(flow.safeReturnPath(undefined)).toBeUndefined();
  });
});
const DOCUMENT = 'https://client.example.com/client.json';

/** A fetch that answers every request with the same body and records nothing. */
function answering(body: string): typeof fetch {
  return async () => new Response(body, { status: 200 });
}

describe('AppAuthFactory.metadataFetch', () => {
  it('refuses an address that is not https', async () => {
    const fetchResource = factory().metadataFetch(answering('{}'));
    const response = await fetchResource(
      'http://client.example.com/client.json',
    );
    expect(response.status).toBe(400);
  });

  it('refuses an address that is an IP literal', async () => {
    const fetchResource = factory().metadataFetch(answering('{}'));
    const response = await fetchResource('https://10.0.0.1/client.json');
    expect(response.status).toBe(400);
  });

  it('passes the answer through when the document is within the size limit', async () => {
    const fetchResource = factory().metadataFetch(answering('{"a":1}'));
    const response = await fetchResource(DOCUMENT);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"a":1}');
  });

  it('answers 502 when the document is over the size limit', async () => {
    const fetchResource = factory().metadataFetch(
      answering('x'.repeat(MAX_METADATA_BYTES + 1)),
    );
    const response = await fetchResource(DOCUMENT);
    expect(response.status).toBe(502);
  });

  it('asks for the document without following redirects', async () => {
    const seen: RequestInit[] = [];
    const fetchResource = factory().metadataFetch(async (_url, init) => {
      seen.push(init ?? {});
      return new Response('{}', { status: 200 });
    });
    await fetchResource(DOCUMENT);
    expect(seen[0]?.redirect).toBe('manual');
  });
});
const MIGRATION = '0022_better_auth.sql';

/**
 * A database as it is when 0022 runs: one person from before Better Auth, with
 * the migration applied to it afterwards, as D1 applies it.
 */
const MCP_RESOURCE = 'https://chowdown.apps.mrida.ng/mcp';

function migratedWithOnePerson(before = '') {
  const earlier = APP_MIGRATIONS.slice(0, APP_MIGRATIONS.indexOf(MIGRATION));
  const made = sqliteDatabase(...earlier);
  made.raw.exec(`
    INSERT INTO users (id, google_sub, email, name, created_at, updated_at)
    VALUES (7, 'sub-7', 'Ann@Example.com', 'Ann', '2026-01-02T03:04:05.000Z', '2026-01-02T03:04:05.000Z');
  `);
  made.raw.exec(before);
  made.raw.exec(migrationSql(MIGRATION));
  return made;
}

/** The Better Auth context over a database, with fixed sign-in settings. */
async function contextOver(db: ReturnType<typeof migratedWithOnePerson>['db']) {
  const auth = factoryOver(db).create({
    database: db,
    baseUrl: 'https://chowdown.test',
    secret: 'test-secret-with-enough-length-for-signing',
    google: { clientId: 'client-id', clientSecret: 'client-secret' },
  });
  return auth.$context;
}

/** The count of rows in a table. */
function countOf(
  raw: ReturnType<typeof migratedWithOnePerson>['raw'],
  table: string,
): number {
  return Number(raw.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.['n']);
}

describe('AppAuthFactory.create', () => {
  it('links every carried client to the MCP resource, so it can authorize', () => {
    const made = migratedWithOnePerson(`
      INSERT INTO oauth_clients (client_id, kind, client_name, redirect_uris, created_at)
      VALUES ('carried-client', 'dcr', 'Carried', '["https://client.example/cb"]', '2026-01-01T00:00:00.000Z');
    `);
    expect(
      made.raw.prepare('SELECT identifier FROM oauth_resource').all(),
    ).toEqual([{ identifier: MCP_RESOURCE }]);
    expect(
      made.raw
        .prepare('SELECT client_id, resource_id FROM oauth_client_resource')
        .all(),
    ).toEqual([{ client_id: 'carried-client', resource_id: MCP_RESOURCE }]);
  });

  it('finds a backfilled person by their Google subject and links them to their users row', async () => {
    const made = migratedWithOnePerson();
    const context = await contextOver(made.db);
    const owner = await context.internalAdapter.findAccountOwnerByKey({
      providerId: 'google',
      accountId: 'sub-7',
    });
    expect(owner?.kind).toBe('owned');
    const link = made.raw
      .prepare('SELECT app_user_id FROM user WHERE id = ?')
      .get(owner?.kind === 'owned' ? owner.user.id : '');
    expect(link?.['app_user_id']).toBe(7);
  });

  it('adds no sign-in user or users row when a backfilled person signs in again', async () => {
    const made = migratedWithOnePerson();
    const context = await contextOver(made.db);
    await context.internalAdapter.findAccountOwnerByKey({
      providerId: 'google',
      accountId: 'sub-7',
    });
    await context.internalAdapter.findUserByEmail('ANN@example.com');
    expect(countOf(made.raw, 'user')).toBe(1);
    expect(countOf(made.raw, 'users')).toBe(1);
  });

  it('links a new sign-up to the users row already kept under its email, not a new one', async () => {
    const made = migratedWithOnePerson();
    made.raw.exec(`
      INSERT INTO users (id, google_sub, email, created_at, updated_at)
      VALUES (9, 'sub-9', 'old@example.com', '2026-03-01', '2026-03-01');
    `);
    const context = await contextOver(made.db);
    const created = await context.internalAdapter.createUser(
      {
        email: 'OLD@example.com',
        name: 'Old',
        emailVerified: true,
      },
      { method: 'oauth', oauth: { providerId: 'google' } },
    );
    const link = made.raw
      .prepare('SELECT app_user_id FROM user WHERE id = ?')
      .get(created.id);
    expect(link?.['app_user_id']).toBe(9);
    expect(countOf(made.raw, 'users')).toBe(2);
  });

  it('makes a users row with no Google subject for a brand new person and links to it', async () => {
    const made = migratedWithOnePerson();
    const context = await contextOver(made.db);
    const created = await context.internalAdapter.createUser(
      {
        email: 'new@example.com',
        name: 'New',
        emailVerified: true,
      },
      { method: 'oauth', oauth: { providerId: 'google' } },
    );
    const link = made.raw
      .prepare(
        'SELECT u.id AS id, u.google_sub AS google_sub, s.app_user_id AS app_user_id FROM user s JOIN users u ON u.id = s.app_user_id WHERE s.id = ?',
      )
      .get(created.id);
    expect(link?.['google_sub']).toBeNull();
    expect(link?.['app_user_id']).toBe(link?.['id']);
    expect(created.id).not.toBe(String(link?.['id']));
  });
});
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
      expect(!caller.ok && caller.response.status).toBe(403);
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
