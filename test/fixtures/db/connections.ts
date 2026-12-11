import { SCOPE_READ } from '@/domain/mcp/app';
import type { DatabaseSync } from 'node:sqlite';

/** An ISO time as the epoch milliseconds Better Auth's timestamp columns hold. */
const at = (iso: string): number => Date.parse(iso);

/**
 * Two people (app users 7 and 8) and two apps, as the connections tests need
 * them. Ann (7) has two approvals of Claude (`g1-old` and `g1`, the second
 * used on 2026-03-02) and one of ChatGPT (`g2`); Bob (8) has one of Claude
 * (`g3`). Every approval is a row of Better Auth's `oauth_consent` table.
 *
 * @param raw - a database with every migration applied
 */
export function seedConnections(raw: DatabaseSync): void {
  const people = raw.prepare(
    'INSERT INTO user (id, name, email, email_verified, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, 0, 0, ?)',
  );
  people.run('u7', 'Ann', 'ann@example.com', 7);
  people.run('u8', 'Bob', 'bob@example.com', 8);
  const apps = raw.prepare(
    'INSERT INTO oauth_client (id, client_id, name, redirect_uris) VALUES (?, ?, ?, ?)',
  );
  apps.run('c1', 'c1', 'Claude', '[]');
  apps.run('c2', 'c2', 'ChatGPT', '[]');
  const approvals = raw.prepare(
    'INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  const read = JSON.stringify([SCOPE_READ]);
  const resources = JSON.stringify(['r']);
  const approve = (id: string, client: string, person: string, iso: string) =>
    approvals.run(id, client, person, resources, read, at(iso), at(iso));
  approve('g1-old', 'c1', 'u7', '2026-02-01T00:00:00.000Z');
  approve('g1', 'c1', 'u7', '2026-03-01T00:00:00.000Z');
  approve('g2', 'c2', 'u7', '2026-02-15T00:00:00.000Z');
  approve('g3', 'c1', 'u8', '2026-03-01T00:00:00.000Z');
  raw
    .prepare(
      'INSERT INTO oauth_access_token (id, client_id, user_id, scopes, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run('a1', 'c1', 'u7', read, at('2026-03-02T00:00:00.000Z'));
}
