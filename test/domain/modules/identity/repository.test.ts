import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { getDatabase } from '@/domain/db/client';
import {
  ConnectionRepository,
  UserRepository,
} from '@/domain/modules/identity';
import {
  ClientDescriber,
  NEUTRAL_CLIENT_NAME,
  SCOPE_READ,
  SCOPE_WRITE,
  SecurityLog,
} from '@/domain/modules/oauth';
import { isObject } from '@/domain/pure/http/api/json';
import { openWorld } from '../../../app/api/world';
import { fakeDb, firstArgOf } from '../../../fixtures/db/fake-db';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { seedConnections } from '../../../fixtures/db/connections';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import { quietSecurityLogs } from '../../../fixtures/quiet-logs';
import { insertUser } from '../../../fixtures/session-fixture';
import type { Database } from '@/lib/cloudflare';
import type { ConnectionNaming } from '@/domain/modules/identity';
import type { Call } from '../../../fixtures/db/fake-db';
import type { World } from '../../../app/api/world';

const collator = new Intl.Collator();

/** A database with every migration applied and two people in it. */
function seededUsers() {
  const made = sqliteDatabase(...APP_MIGRATIONS);
  const user = made.raw.prepare(
    "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (?, ?, ?, '2026-01-01', '2026-01-01')",
  );
  user.run(1, 'sub-1', 'a@b.com');
  user.run(2, 'sub-2', 'c@d.com');
  return made;
}

const saved = { id: 7, email: 'a@b.com' };

/** The `set` the conflict clause of an upsert carries. */
function updateOf(calls: readonly Call[]) {
  const set = firstArgOf(calls, 'onConflictDoUpdate')['set'];
  if (!isObject(set)) {
    throw new Error('expected the conflict clause to carry a set');
  }
  return set;
}

describe('UserRepository.upsert', () => {
  it('returns the saved row', async () => {
    const { db } = fakeDb({ insert: [[saved]] });
    expect(
      await new UserRepository(db).upsert({
        google_sub: 's',
        email: 'a@b.com',
      }),
    ).toBe(saved);
  });

  it('inserts what it was given and nulls the rest', async () => {
    const { db, calls } = fakeDb({ insert: [[saved]] });
    await new UserRepository(db).upsert({
      google_sub: 's',
      email: 'a@b.com',
      name: 'Ann',
    });
    expect(calls.find((c) => c.method === 'values')?.args[0]).toMatchObject({
      google_sub: 's',
      email: 'a@b.com',
      name: 'Ann',
      picture: null,
      refresh_token_enc: null,
    });
  });

  it('on a return visit overwrites only what was supplied', async () => {
    const { db, calls } = fakeDb({ insert: [[saved]] });
    await new UserRepository(db).upsert({
      google_sub: 's',
      email: 'a@b.com',
      name: 'Ann',
    });
    const set = updateOf(calls);
    expect(Object.keys(set).toSorted((a, b) => collator.compare(a, b))).toEqual(
      ['email', 'name', 'updated_at'],
    );
  });

  it('replaces the refresh token only when a new one comes (Google omits it on silent grants)', async () => {
    const without = fakeDb({ insert: [[saved]] });
    await new UserRepository(without.db).upsert({
      google_sub: 's',
      email: 'a@b.com',
    });
    expect(updateOf(without.calls)).not.toHaveProperty('refresh_token_enc');
    const withToken = fakeDb({ insert: [[saved]] });
    await new UserRepository(withToken.db).upsert({
      google_sub: 's',
      email: 'a@b.com',
      refresh_token_enc: 'sealed',
    });
    expect(updateOf(withToken.calls)).toMatchObject({
      refresh_token_enc: 'sealed',
    });
  });

  it('throws if the database returns no row', async () => {
    const { db } = fakeDb({ insert: [[]] });
    await expect(
      new UserRepository(db).upsert({ google_sub: 's', email: 'a@b.com' }),
    ).rejects.toThrow('returned no row');
  });
});

describe('findById', () => {
  it('looks the user up', async () => {
    const { db } = fakeDb({ select: [[saved]] });
    expect(await new UserRepository(db).findById(7)).toBe(saved);
  });
});

describe('the small updates', () => {
  it('store the measurement system, or clear it', async () => {
    const { db, calls } = fakeDb();
    await new UserRepository(db).setUnits(7, 'us');
    await new UserRepository(db).setUnits(7, null);
    const sets = calls.filter((c) => c.method === 'set').map((c) => c.args[0]);
    expect(sets[0]).toMatchObject({ units: 'us' });
    expect(sets[1]).toMatchObject({ units: null });
  });

  it('store the Recipes folder and the sealed refresh token', async () => {
    const { db, calls } = fakeDb();
    await new UserRepository(db).setRecipesFolderId(7, 'folder');
    await new UserRepository(db).setRefreshToken(7, 'sealed');
    const sets = calls.filter((c) => c.method === 'set').map((c) => c.args[0]);
    expect(sets[0]).toMatchObject({ recipes_folder_id: 'folder' });
    expect(sets[1]).toMatchObject({ refresh_token_enc: 'sealed' });
  });

  it('forget the refresh token, for everyone or only if it is still the one that failed', async () => {
    const { db, calls } = fakeDb();
    await new UserRepository(db).clearRefreshToken(7);
    await new UserRepository(db).clearRefreshToken(7, 'sealed');
    const sets = calls.filter((c) => c.method === 'set').map((c) => c.args[0]);
    expect(sets).toHaveLength(2);
    expect(sets[0]).toMatchObject({ refresh_token_enc: null });
    expect(calls.filter((c) => c.method === 'where')).toHaveLength(2);
  });
});

describe('session epoch', () => {
  it('starts at zero, is read back, and is undefined for an account that is gone', async () => {
    const { db } = seededUsers();
    expect(await new UserRepository(db).getSessionEpoch(1)).toBe(0);
    expect(await new UserRepository(db).getSessionEpoch(99)).toBeUndefined();
  });

  it("moves one person's epoch on and leaves everyone else's", async () => {
    const { db } = seededUsers();
    await new UserRepository(db).bumpSessionEpoch(1);
    await new UserRepository(db).bumpSessionEpoch(1);
    expect(await new UserRepository(db).getSessionEpoch(1)).toBe(2);
    expect(await new UserRepository(db).getSessionEpoch(2)).toBe(0);
  });

  it('is part of the row a sign-in returns', async () => {
    const { db } = seededUsers();
    const user = await new UserRepository(db).upsert({
      google_sub: 'sub-3',
      email: 'e@f.com',
    });
    expect(user.session_epoch).toBe(0);
  });
});

describe('claimDriveLease', () => {
  const at = new Date('2026-03-01T12:00:00.000Z');
  const later = (seconds: number) => new Date(at.getTime() + seconds * 1000);

  it('gives the turn to the first caller and refuses the next within a minute', async () => {
    const { db } = seededUsers();
    expect(await new UserRepository(db).claimDriveLease(1, at)).toBe(true);
    expect(await new UserRepository(db).claimDriveLease(1, later(30))).toBe(
      false,
    );
  });

  it('gives it again once a minute has passed', async () => {
    const { db } = seededUsers();
    await new UserRepository(db).claimDriveLease(1, at);
    expect(await new UserRepository(db).claimDriveLease(1, later(61))).toBe(
      true,
    );
  });

  it('keeps a turn per person', async () => {
    const { db } = seededUsers();
    await new UserRepository(db).claimDriveLease(1, at);
    expect(await new UserRepository(db).claimDriveLease(2, at)).toBe(true);
  });

  it('lets exactly one of several simultaneous callers win', async () => {
    const { db } = seededUsers();
    const wins = await Promise.all([
      new UserRepository(db).claimDriveLease(1, at),
      new UserRepository(db).claimDriveLease(1, at),
      new UserRepository(db).claimDriveLease(1, at),
    ]);
    expect(wins.filter(Boolean)).toHaveLength(1);
  });

  it('refuses for an account that does not exist', async () => {
    const { db } = seededUsers();
    expect(await new UserRepository(db).claimDriveLease(99, at)).toBe(false);
  });
});

describe('claimBackfillLease', () => {
  const at = new Date('2026-03-01T12:00:00.000Z');
  const later = (seconds: number) => new Date(at.getTime() + seconds * 1000);

  it('is held for two minutes by whoever takes it first', async () => {
    const { db } = seededUsers();
    expect(await new UserRepository(db).claimBackfillLease(1, at)).toBe(true);
    expect(await new UserRepository(db).claimBackfillLease(1, later(119))).toBe(
      false,
    );
  });

  it('can be taken again when the lease has run out', async () => {
    const { db } = seededUsers();
    await new UserRepository(db).claimBackfillLease(1, at);
    expect(await new UserRepository(db).claimBackfillLease(1, later(121))).toBe(
      true,
    );
  });

  it('is independent of the sync turn', async () => {
    const { db } = seededUsers();
    await new UserRepository(db).claimDriveLease(1, at);
    expect(await new UserRepository(db).claimBackfillLease(1, at)).toBe(true);
  });
});

describe('claim', () => {
  it('returns the row already kept under the same email, ignoring case, without adding one', async () => {
    const { db, raw } = seededUsers();
    const claimed = await new UserRepository(db).claim({ email: 'A@B.COM' });
    expect(claimed.id).toBe(1);
    expect(raw.prepare('SELECT COUNT(*) AS n FROM users').get()?.['n']).toBe(2);
  });

  it('adds a row with no Google subject for a person it has not seen', async () => {
    const { db } = seededUsers();
    const claimed = await new UserRepository(db).claim({
      email: 'new@x.com',
      name: 'New',
    });
    expect(claimed.google_sub).toBeNull();
    expect(claimed.name).toBe('New');
  });
});

const describer = new ClientDescriber();
const securityLog = new SecurityLog();

quietSecurityLogs();

/** How the oauth module names an app, as the composition root hands it over. */
const naming: ConnectionNaming = {
  domainOf: (clientId) => {
    const identity = describer.identify({
      clientId,
      kind: clientId.startsWith('https://') ? 'cimd' : 'dcr',
    });
    return identity.kind === 'domain' ? identity.domain : null;
  },
  displayName: (raw) => describer.sanitiseName(raw, NEUTRAL_CLIENT_NAME),
  revoked: (fields) => {
    securityLog.record('oauth.grant_revoked', fields);
  },
};

/** The repository over a database. */
function repo(db: Database): ConnectionRepository {
  return new ConnectionRepository(db, naming);
}

/** A database with every migration applied and the connections of Ann (7) and Bob (8). */
function seededConnections() {
  const made = sqliteDatabase(...APP_MIGRATIONS);
  seedConnections(made.raw);
  return made;
}

/** The plan of one statement, as one line of text. */
function planOf(
  raw: ReturnType<typeof seededConnections>['raw'],
  sql: string,
): string {
  return raw
    .prepare(`EXPLAIN QUERY PLAN ${sql}`)
    .all()
    .map((row) => String(row['detail']))
    .join(' ');
}

describe('ConnectionRepository.listConnectedApps', () => {
  it('lists each app once, newest approval first, with its newest date and latest use', async () => {
    const { db } = seededConnections();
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
    const { db, raw } = seededConnections();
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
    const { db, raw } = seededConnections();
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
    const { db } = seededConnections();
    expect(await repo(db).listConnectedApps(99)).toEqual([]);
  });
});

describe('revokeConnectedApp', () => {
  it('ends every approval of the app and the tokens issued to it, and no other app', async () => {
    const { db, raw } = seededConnections();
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
    const { db, raw } = seededConnections();
    expect(await repo(db).revokeConnectedApp(7, 'g3')).toBe(false);
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_consent').get(),
    ).toEqual({ n: 4 });
  });

  it('refuses an approval that does not exist', async () => {
    const { db } = seededConnections();
    expect(await repo(db).revokeConnectedApp(7, 'nope')).toBe(false);
  });
});

describe('userHasConnectedLogo', () => {
  it('is true for the picture of an app the person has connected', async () => {
    const { db, raw } = seededConnections();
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
    const { db, raw } = seededConnections();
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
    const { db, raw } = seededConnections();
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
    const { db, raw } = seededConnections();
    await repo(db).purgeOAuthData(
      Date.parse('2026-03-05T00:00:00.000Z') / 1000,
    );
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_consent').get(),
    ).toEqual({ n: 4 });
  });

  it('runs the sweeps without failing', async () => {
    const { db } = seededConnections();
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
    const { raw } = seededConnections();
    expect(planOf(raw, sql)).toContain(index);
  });
});

describe('UserRepository on the app database', () => {
  let world: World;
  let users: UserRepository;

  beforeEach(() => {
    world = openWorld();
    users = new UserRepository(getDatabase());
  });

  afterEach(async () => {
    await world.close();
  });

  it('loads a person by id, and nobody for an unknown id', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    const ada = await users.findById(3);
    expect(ada?.email).toBe('ada@b.com');
    expect(await users.findById(99)).toBeUndefined();
  });

  it('reads the epoch, and moves it on when everything is ended', async () => {
    insertUser(world.raw, { id: 3, session_epoch: 2 });
    expect(await users.getSessionEpoch(3)).toBe(2);
    await users.bumpSessionEpoch(3);
    expect(await users.getSessionEpoch(3)).toBe(3);
    expect(await users.getSessionEpoch(99)).toBeUndefined();
  });
});
