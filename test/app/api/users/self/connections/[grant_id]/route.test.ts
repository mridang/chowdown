import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { z } from 'zod';

import { SCOPE_WRITE } from '@/domain/mcp/app';
import { makeConnectionItem } from '@/app/_api/connections';
import { quietSecurityLogs } from '../../../../../../domain/modules/oauth/quiet-logs';
import {
  installCloudflareContext,
  sqliteD1,
} from '../../../../../../fixtures/db/sqlite-d1';
import { seedConnections } from '../../../../../../fixtures/db/connections';
import { APP_MIGRATIONS } from '../../../../../../fixtures/db/migrations';
import type { DatabaseSync } from 'node:sqlite';
import type { CurrentUserResolver } from '@/app/_api/auth';

/** Who is signed in; null means nobody. */
/** `ended`: the person signed out everywhere, though the cookie itself still verifies. */
interface SessionState {
  uid: number | null;
  ended: boolean;
}

const session: SessionState = {
  uid: 7,
  ended: false,
};

/** Identity injected in place of the session cookie. */
const resolver: CurrentUserResolver = {
  currentUid: async () => session.uid,
  currentLiveUid: async () => (session.ended ? null : session.uid),
  currentUser: async () => null,
};

const { DELETE } = makeConnectionItem(resolver).handlers();

quietSecurityLogs();

let raw: DatabaseSync;
let restore: () => void;

beforeEach(() => {
  session.uid = 7;
  session.ended = false;
  const made = sqliteD1(...APP_MIGRATIONS);
  raw = made.raw;
  restore = installCloudflareContext(made.d1);
  seedConnections(raw);
});

afterEach(() => restore());

const URL = 'https://app.test/api/users/self/connections';

describe('DELETE /api/users/self/connections/:grant_id', () => {
  const del = async (id: string, headers: Record<string, string> = {}) =>
    DELETE(
      new Request(`${URL}/${id}`, {
        method: 'DELETE',
        headers: { 'sec-fetch-site': 'same-origin', ...headers },
      }),
      { params: Promise.resolve({ grant_id: id }) },
    );

  it('disconnects the app, including any older grant for it, with 204', async () => {
    const res = await del('g1');
    expect(res.status).toBe(204);
    expect(
      raw
        .prepare('SELECT id FROM oauth_consent ORDER BY id')
        .all()
        .map((row) => row['id']),
    ).toEqual(['g2', 'g3']);
  });

  it("answers 404 for another user's grant and leaves it alone", async () => {
    const res = await del('g3');
    expect(res.status).toBe(404);
    expect(
      raw
        .prepare("SELECT COUNT(*) AS n FROM oauth_consent WHERE id = 'g3'")
        .get(),
    ).toEqual({ n: 1 });
  });

  it('answers 404 for a grant that does not exist', async () => {
    const res = await del('nope');
    expect(res.status).toBe(404);
  });

  it('revokes an app with a newer read-only install and an older edit-capable one in one go', async () => {
    raw
      .prepare(
        `INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g1-edit', 'c1', 'u7', '["r"]', '["${SCOPE_WRITE}"]', ${Date.parse('2026-01-15T00:00:00.000Z')}, ${Date.parse('2026-01-15T00:00:00.000Z')})`,
      )
      .run();
    const res = await del('g1');
    expect(res.status).toBe(204);
    expect(
      raw
        .prepare(
          "SELECT COUNT(*) AS n FROM oauth_consent WHERE client_id = 'c1' AND user_id = 'u7'",
        )
        .get(),
    ).toEqual({ n: 0 });
  });

  it('logs the disconnection', async () => {
    const info = jest.spyOn(console, 'info').mockImplementation(() => {});
    await del('g1');
    expect(
      info.mock.calls.map(([line]) =>
        z.record(z.string(), z.unknown()).parse(JSON.parse(String(line))),
      ),
    ).toContainEqual(
      expect.objectContaining({
        event: 'oauth.grant_revoked',
        grantId: 'g1',
        userId: 7,
        grants: 2,
        reason: 'disconnected_by_user',
      }),
    );
    info.mockRestore();
  });

  it('answers 401 for a session that was ended everywhere, and revokes nothing', async () => {
    session.ended = true;
    const res = await del('g1');
    expect(res.status).toBe(401);
    expect(
      raw.prepare('SELECT COUNT(*) AS n FROM oauth_consent').get(),
    ).toEqual({ n: 4 });
  });

  it('answers 401 when nobody is signed in', async () => {
    session.uid = null;
    const res = await del('g1');
    expect(res.status).toBe(401);
  });

  it('answers 403 to a cross-site request', async () => {
    const res = await del('g1', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });
});
