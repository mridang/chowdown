import { describe, expect, it } from '@jest/globals';

import { UserRepository } from '@/domain/modules/identity';
import { SIGN_IN_TABLES } from '@/domain/modules/session';
import { AppAuthFactory, MAX_METADATA_BYTES } from '@/domain/pure/signin';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
} from '@/domain/db/schema';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import { migrationSql } from '../../../helpers/db/migrations';
import type { Database } from '@/lib/cloudflare';

const oauthTables = {
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};

/** The factory over a database, as the composition root builds it. */
const factoryOver = (db: Database) =>
  new AppAuthFactory(new UserRepository(db), {
    ...SIGN_IN_TABLES,
    ...oauthTables,
  });
const factory = () => factoryOver(sqliteDatabase().db);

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
