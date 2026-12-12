import { describe, expect, it } from '@jest/globals';

import { ConnectionRepository } from '@/domain/modules/identity/connections';
import {
  NEUTRAL_CLIENT_NAME,
  SCOPE_READ,
  SCOPE_WRITE,
  clientIdentity,
  logSecurityEvent,
  sanitiseDisplayName,
} from '@/domain/modules/oauth';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { seedConnections } from '../../../fixtures/db/connections';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import { quietSecurityLogs } from '../oauth/quiet-logs';
import type { Database } from '@/lib/cloudflare';
import type { ConnectionNaming } from '@/domain/modules/identity';

quietSecurityLogs();

/** How the oauth module names an app, as the composition root hands it over. */
const naming: ConnectionNaming = {
  domainOf: (clientId) => {
    const identity = clientIdentity({
      clientId,
      kind: clientId.startsWith('https://') ? 'cimd' : 'dcr',
    });
    return identity.kind === 'domain' ? identity.domain : null;
  },
  displayName: (raw) => sanitiseDisplayName(raw, NEUTRAL_CLIENT_NAME),
  revoked: (fields) => {
    logSecurityEvent('oauth.grant_revoked', fields);
  },
};

/** The repository over a database. */
function repo(db: Database): ConnectionRepository {
  return new ConnectionRepository(db, naming);
}

/** A database with every migration applied and the connections of Ann (7) and Bob (8). */
function seeded() {
  const made = sqliteDatabase(...APP_MIGRATIONS);
  seedConnections(made.raw);
  return made;
}

/** The plan of one statement, as one line of text. */
function planOf(raw: ReturnType<typeof seeded>['raw'], sql: string): string {
  return raw
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all()
    .map((row) => String(row['detail']))
    .join(' ');
}

describe('listConnectedApps', () => {
  it('lists each app once, newest approval first, with its newest date and latest use', async () => {
    const { db } = seeded();
    expect(await repo(db).listConnectedApps(7)).toEqual([
      {
        grantId: 'g1',
        name: 'Claude',
        scope: [SCOPE_READ],
        installs: 2,
        domain: null,
        logoUri: null,
        connectedAt: '2026-03-01T00:00:00.000Z',
        lastUsedAt: '2026-03-02T00:00:00.000Z',
      },
      {
        grantId: 'g2',
        name: 'ChatGPT',
        scope: [SCOPE_READ],
        installs: 1,
        domain: null,
        logoUri: null,
        connectedAt: '2026-02-15T00:00:00.000Z',
        lastUsedAt: null,
      },
    ]);
  });

  it('shows the widest access of an app across its approvals', async () => {
    const { db, raw } = seeded();
    raw
      .prepare(
        `INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g1-edit', 'c1', 'u7', '["r"]', '["${SCOPE_WRITE}"]', 1, 1)`,
      )
      .run();
    const [claude] = await repo(db).listConnectedApps(7);
    expect(claude?.scope).toEqual([SCOPE_READ, SCOPE_WRITE]);
    expect(claude?.installs).toBe(3);
  });

  it('names the domain and the logo of an app whose id is a metadata-document URL', async () => {
    const { db, raw } = seeded();
    raw
      .prepare(
        "INSERT INTO oauth_client (id, client_id, name, redirect_uris, icon) VALUES ('https://claude.ai/meta.json', 'https://claude.ai/meta.json', 'Claude (web)', '[]', 'https://claude.ai/logo.png')",
      )
      .run();
    raw
      .prepare(
        `INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g4', 'https://claude.ai/meta.json', 'u7', '["r"]', '["${SCOPE_READ}"]', 9999999999999, 9999999999999)`,
      )
      .run();
    const [web] = await repo(db).listConnectedApps(7);
    expect(web).toMatchObject({
      grantId: 'g4',
      name: 'Claude (web)',
      domain: 'claude.ai',
      logoUri: 'https://claude.ai/logo.png',
    });
  });

  it('lists nothing for a person with no approvals', async () => {
    const { db } = seeded();
    expect(await repo(db).listConnectedApps(99)).toEqual([]);
  });
});

describe('revokeConnectedApp', () => {
  it('ends every approval of the app and the tokens issued to it, and no other app', async () => {
    const { db, raw } = seeded();
    expect(await repo(db).revokeConnectedApp(7, 'g1')).toBe(true);
    expect(
      raw
        .prepare('SELECT id FROM oauth_consent ORDER BY id')
        .all()
        .map((row) => row['id']),
    ).toEqual(['g2', 'g3']);
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_access_token').get(),
    ).toEqual({ n: 0 });
  });

  it("refuses another person's approval and changes nothing", async () => {
    const { db, raw } = seeded();
    expect(await repo(db).revokeConnectedApp(7, 'g3')).toBe(false);
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_consent').get(),
    ).toEqual({ n: 4 });
  });

  it('refuses an approval that does not exist', async () => {
    const { db } = seeded();
    expect(await repo(db).revokeConnectedApp(7, 'nope')).toBe(false);
  });
});

describe('userHasConnectedLogo', () => {
  it('is true for the picture of an app the person has connected', async () => {
    const { db, raw } = seeded();
    raw
      .prepare(
        "INSERT INTO oauth_client (id, client_id, name, redirect_uris, icon) VALUES ('https://claude.ai/meta.json', 'https://claude.ai/meta.json', 'Claude (web)', '[]', 'https://claude.ai/logo.png')",
      )
      .run();
    raw
      .prepare(
        `INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g4', 'https://claude.ai/meta.json', 'u7', '["r"]', '["${SCOPE_READ}"]', 1, 1)`,
      )
      .run();
    expect(
      await repo(db).userHasConnectedLogo(7, 'https://claude.ai/logo.png'),
    ).toBe(true);
    expect(
      await repo(db).userHasConnectedLogo(8, 'https://claude.ai/logo.png'),
    ).toBe(false);
  });
});

describe('purgeOAuthData', () => {
  const NOW = Date.parse('2027-01-01T00:00:00.000Z') / 1000;

  it('removes expired access tokens and keeps live ones', async () => {
    const { db, raw } = seeded();
    raw
      .prepare(
        "INSERT INTO oauth_access_token (id, client_id, user_id, scopes, expires_at, created_at) VALUES ('old', 'c1', 'u7', 'x', ?, 1), ('live', 'c1', 'u7', 'x', ?, 1)",
      )
      .run(
        Date.parse('2026-02-01T00:00:00.000Z'),
        Date.parse('2027-06-01T00:00:00.000Z'),
      );
    await repo(db).purgeOAuthData(
      Date.parse('2026-03-05T00:00:00.000Z') / 1000,
    );
    expect(
      raw
        .prepare('SELECT id FROM oauth_access_token ORDER BY id')
        .all()
        .map((row) => row['id']),
    ).toEqual(['a1', 'live']);
  });

  it('ends an approval idle for half a year, with its refresh tokens', async () => {
    const { db, raw } = seeded();
    raw
      .prepare(
        "INSERT INTO oauth_refresh_token (id, token, client_id, user_id, scopes, created_at, expires_at) VALUES ('r1', 't1', 'c2', 'u7', 'x', 1, ?)",
      )
      .run(Date.parse('2027-06-01T00:00:00.000Z'));
    await repo(db).purgeOAuthData(NOW);
    expect(
      raw
        .prepare("SELECT COUNT(*) AS n FROM oauth_consent WHERE id = 'g2'")
        .get(),
    ).toEqual({ n: 0 });
    expect(
      raw
        .prepare(
          "SELECT COUNT(*) AS n FROM oauth_refresh_token WHERE id = 'r1'",
        )
        .get(),
    ).toEqual({ n: 0 });
  });

  it('keeps an approval that was used recently', async () => {
    const { db, raw } = seeded();
    await repo(db).purgeOAuthData(
      Date.parse('2026-03-05T00:00:00.000Z') / 1000,
    );
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_consent').get(),
    ).toEqual({ n: 4 });
  });

  it('runs the sweeps without failing', async () => {
    const { db } = seeded();
    await expect(repo(db).sweeps().purgeOAuth()).resolves.toBeUndefined();
  });
});

describe('the background sweep and lookups read by index', () => {
  it.each([
    ['SELECT id FROM user WHERE app_user_id = 7', 'idx_user_app_user_id'],
    [
      'SELECT id FROM oauth_consent WHERE updated_at < 1',
      'idx_oauth_consent_updated_at',
    ],
    [
      'DELETE FROM oauth_access_token WHERE expires_at < 1',
      'idx_oauth_access_token_expires_at',
    ],
  ])('%s uses %s', (sql, index) => {
    const { raw } = seeded();
    expect(planOf(raw, sql)).toContain(index);
  });
});
