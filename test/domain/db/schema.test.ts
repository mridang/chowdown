import { DatabaseSync } from 'node:sqlite';
import { is } from 'drizzle-orm';
import { SQLiteTable, getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from '@jest/globals';

const schema = await import('@/domain/db/schema');
import { APP_MIGRATIONS } from '../../fixtures/db/migrations';
import { sqliteD1 } from '../../fixtures/db/sqlite-d1';
import { migrationSql } from '../../helpers/db/migrations';

const collator = new Intl.Collator();

/** The column names SQLite reports for a table, sorted. */
function columnsOf(raw: DatabaseSync, table: string): readonly string[] {
  return raw
    .prepare(`PRAGMA table_info(${table})`)
    .all()
    .map((row) => String(row['name']))
    .toSorted((a, b) => collator.compare(a, b));
}

/** The names of the indexes SQLite reports for a table. */
function indexesOf(raw: DatabaseSync, table: string): readonly string[] {
  return raw
    .prepare(`PRAGMA index_list(${table})`)
    .all()
    .map((row) => String(row['name']));
}

/** The drizzle tables of the schema file, by their SQL name. */
const tables = new Map(
  Object.values(schema)
    .filter((value) => is(value, SQLiteTable))
    .map((table) => [getTableConfig(table).name, table] as const),
);

describe('the schema file and the migrations', () => {
  const { raw } = sqliteD1(...APP_MIGRATIONS);

  it('finds the tables of the schema', () => {
    expect(tables.size).toBeGreaterThan(0);
  });

  it.each([...tables.keys()])(
    'declares the table %s with the columns and indexes the migrations create',
    (name) => {
      const table = tables.get(name);
      expect(table).toBeDefined();
      const config = getTableConfig(table!);
      expect(columnsOf(raw, name)).toEqual(
        config.columns
          .map((column) => column.name)
          .toSorted((a, b) => collator.compare(a, b)),
      );
      // Every index the schema names exists (the database may carry more, such
      // as the legacy unique constraint on recipes.drive_file_id).
      const present = indexesOf(raw, name);
      for (const index of config.indexes) {
        expect(present).toContain(index.config.name);
      }
    },
  );
});

/**
 * Migration 0022 rebuilds `users` and adds the Better Auth tables. It is run
 * here the way D1 runs it: inside one transaction, with foreign keys on, over a
 * database that already holds people and their data. It drops nothing.
 */
describe('migration 0022 (Better Auth)', () => {
  const index = APP_MIGRATIONS.indexOf('0022_better_auth.sql');
  const earlier = APP_MIGRATIONS.slice(0, index);
  const file = APP_MIGRATIONS[index]!;

  /** A database before 0022, with two people, and a row in every table that holds a user's id. */
  function seededBefore(): DatabaseSync {
    const raw = new DatabaseSync(':memory:');
    raw.exec('PRAGMA foreign_keys = ON');
    for (const name of earlier) {
      raw.exec(migrationSql(name));
    }
    raw.exec(`
      INSERT INTO users (id, google_sub, email, name, refresh_token_enc, recipes_folder_id, units, session_epoch, created_at, updated_at)
      VALUES (1, 'sub-1', 'Ann@B.com', 'Ann', 'enc-1', 'folder-1', 'metric', 3, '2026-01-02T03:04:05.000Z', '2026-02-02T00:00:00.000Z'),
             (2, 'sub-2', 'c@d.com', NULL, NULL, NULL, NULL, 0, '2026-01-09T00:00:00.000Z', '2026-01-09T00:00:00.000Z');
      INSERT INTO recipes (id, drive_file_id, name, source, first_opened_at, last_opened_at, user_id)
      VALUES (1, 'f-1', 'Soup', 'x', '2026-01-01', '2026-01-01', 1),
             (2, 'f-2', 'Cake', 'x', '2026-01-01', '2026-01-01', 2);
      INSERT INTO favourites (user_id, drive_file_id, created_at) VALUES (1, 'f-1', '2026-01-03'), (2, 'f-2', '2026-01-03');
      INSERT INTO embeddings (user_id, drive_file_id, title, vector) VALUES (1, 'f-1', 'Soup', '[0.1]');
      INSERT INTO recipe_imports (id, user_id, status, items, created_at) VALUES ('imp-1', 1, 'done', '[]', '2026-01-04');
      INSERT INTO recipe_images (user_id, drive_file_id, url) VALUES (1, 'f-1', 'https://img/1');
      INSERT INTO rate_limits (key, window_start, count) VALUES ('k', 1, 1);
      INSERT INTO oauth_clients (client_id, kind, client_name, redirect_uris, created_at) VALUES ('c-1', 'dcr', 'App', '[]', '2026-01-05');
      INSERT INTO oauth_grants (id, user_id, client_id, scope, resource, created_at) VALUES ('g-1', 1, 'c-1', 'read', 'r', '2026-01-05');
      INSERT INTO oauth_grants (id, user_id, client_id, scope, resource, created_at, revoked_at) VALUES ('g-2', 2, 'c-1', 'read write', 'r', '2026-01-05', '2026-01-06');
      INSERT INTO oauth_grants (id, user_id, client_id, scope, resource, created_at) VALUES ('g-3', 1, 'c-missing', 'read', 'r', '2026-01-05');
      INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at) VALUES ('h-1', 'c-1', 1, 'r', 'x', 'read', 'r', 1);
      INSERT INTO oauth_tokens (token_hash, kind, grant_id, expires_at) VALUES ('t-1', 'access', 'g-1', 1);
    `);
    return raw;
  }

  /** Apply the migration in one transaction, as D1 does, rolling back if it fails. */
  function migrate(raw: DatabaseSync): void {
    raw.exec('BEGIN');
    try {
      raw.exec(migrationSql(file));
      raw.exec('COMMIT');
    } catch (error) {
      raw.exec('ROLLBACK');
      throw error;
    }
  }

  /** Every table that exists, with all of its rows in rowid order. */
  function snapshot(raw: DatabaseSync): Record<string, readonly unknown[]> {
    const names = raw
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .all()
      .map((row) => String(row['name']));
    return Object.fromEntries(
      names.map((name) => [
        name,
        raw.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all(),
      ]),
    );
  }

  it('is the migration after the last one it builds on', () => {
    expect(index).toBeGreaterThan(0);
    expect(APP_MIGRATIONS[index - 1]).toBe('0021_recipe_images.sql');
  });

  it('keeps every row of every table that existed before, unchanged', () => {
    const raw = seededBefore();
    const before = snapshot(raw);
    migrate(raw);
    const after = snapshot(raw);
    for (const [name, rows] of Object.entries(before)) {
      expect({ table: name, rows: after[name] }).toEqual({ table: name, rows });
    }
  });

  it('keeps the id counter, so an id is never handed out twice', () => {
    const raw = seededBefore();
    migrate(raw);
    expect(
      raw
        .prepare("SELECT seq FROM sqlite_sequence WHERE name = 'users'")
        .get()?.['seq'],
    ).toBe(2);
  });

  it('leaves no foreign key pointing at a missing row', () => {
    const raw = seededBefore();
    migrate(raw);
    expect(raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(
      raw
        .prepare("SELECT sql FROM sqlite_master WHERE name = 'recipes'")
        .get()?.['sql'],
    ).toContain('REFERENCES users');
  });

  it('gives each existing person a sign-in user and a Google account keyed by their old subject', () => {
    const raw = seededBefore();
    migrate(raw);
    expect(
      raw
        .prepare(
          'SELECT u.app_user_id AS app, a.account_id AS sub, a.provider_id AS provider FROM account a JOIN user u ON u.id = a.user_id ORDER BY app',
        )
        .all(),
    ).toEqual([
      { app: 1, sub: 'sub-1', provider: 'google' },
      { app: 2, sub: 'sub-2', provider: 'google' },
    ]);
  });

  it('stores a new sign-up without a Google subject', () => {
    const raw = seededBefore();
    migrate(raw);
    raw
      .prepare(
        "INSERT INTO users (email, created_at, updated_at) VALUES ('new@b.com', '2026-03-01', '2026-03-01')",
      )
      .run();
    expect(raw.prepare('SELECT count(*) AS n FROM users').get()?.['n']).toBe(3);
  });

  it('keeps the lowest id of two emails that differ only in case, and gives the other a placeholder', () => {
    const raw = seededBefore();
    raw
      .prepare(
        "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (9, 'sub-9', 'ann@b.com', '2026-01-01', '2026-01-01')",
      )
      .run();
    migrate(raw);
    expect(
      raw
        .prepare('SELECT app_user_id AS app, email FROM user ORDER BY app')
        .all(),
    ).toEqual([
      { app: 1, email: 'ann@b.com' },
      { app: 2, email: 'c@d.com' },
      { app: 9, email: '9@duplicate.invalid' },
    ]);
  });

  it('still signs in the placeholder person through their own Google account', () => {
    const raw = seededBefore();
    raw
      .prepare(
        "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (9, 'sub-9', 'ann@b.com', '2026-01-01', '2026-01-01')",
      )
      .run();
    migrate(raw);
    expect(
      raw
        .prepare(
          "SELECT u.app_user_id AS app FROM account a JOIN user u ON u.id = a.user_id WHERE a.provider_id = 'google' AND a.account_id = 'sub-9'",
        )
        .get()?.['app'],
    ).toBe(9);
  });

  it('reads an unreadable time as now, so no person is refused for it', () => {
    const raw = seededBefore();
    raw
      .prepare(
        "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (9, 'sub-9', 'x@y.com', 'not a date', 'not a date')",
      )
      .run();
    migrate(raw);
    const row = raw
      .prepare(
        "SELECT created_at AS created FROM user WHERE app_user_id = 9",
      )
      .get();
    expect(Number(row?.['created'])).toBeGreaterThan(Date.parse('2026-01-01'));
  });

  it('carries each assistant under its own client id', () => {
    const raw = seededBefore();
    migrate(raw);
    expect(
      raw.prepare('SELECT client_id AS id FROM oauth_client').all(),
    ).toEqual([{ id: 'c-1' }]);
  });

  it('carries a live approval as a consent with the same grant id, scopes and resource', () => {
    const raw = seededBefore();
    migrate(raw);
    expect(
      raw
        .prepare(
          'SELECT id, client_id, user_id, scopes, resources FROM oauth_consent ORDER BY id',
        )
        .all(),
    ).toEqual([
      {
        id: 'g-1',
        client_id: 'c-1',
        user_id: '1',
        scopes: '["read"]',
        resources: '["r"]',
      },
    ]);
  });

  it('leaves out a revoked approval and an approval whose client was not carried', () => {
    const raw = seededBefore();
    migrate(raw);
    const ids = raw
      .prepare('SELECT id FROM oauth_consent')
      .all()
      .map((row) => row['id']);
    expect(ids).not.toContain('g-2');
    expect(ids).not.toContain('g-3');
  });

  it('keeps only the newest live approval of one person and one client', () => {
    const raw = seededBefore();
    raw
      .prepare(
        "INSERT INTO oauth_grants (id, user_id, client_id, scope, resource, created_at) VALUES ('g-4', 1, 'c-1', 'read write', 'r', '2026-02-01')",
      )
      .run();
    migrate(raw);
    expect(
      raw
        .prepare("SELECT id FROM oauth_consent WHERE user_id = '1'")
        .all()
        .map((row) => row['id']),
    ).toEqual(['g-4']);
  });
});
