import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { getDatabase } from '@/domain/db/client';
import { SessionRepository } from '@/domain/modules/session';
import { openWorld } from '../../../app/api/world';
import { insertUser } from '../../../fixtures/session-fixture';
import type { World } from '../../../app/api/world';

describe('SessionRepository on the app database', () => {
  let world: World;
  let sessions: SessionRepository;

  beforeEach(() => {
    world = openWorld();
    sessions = new SessionRepository(getDatabase());
  });

  afterEach(async () => {
    await world.close();
  });

  it('finds the sign-in ids of a person, and nothing for one who never signed in', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    world.raw
      .prepare(
        'INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, NULL, 1, 1, ?)',
      )
      .run('auth-3', 'Ada', 'ada@b.com', 3);
    expect(await sessions.authUserIdsOf(3)).toEqual(['auth-3']);
    expect(await sessions.authUserIdsOf(99)).toEqual([]);
  });

  it('ends every session of a person and leaves the others', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    insertUser(world.raw, { id: 4, email: 'bob@b.com' });
    const addUser = world.raw.prepare(
      'INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, NULL, 1, 1, ?)',
    );
    addUser.run('auth-3', 'Ada', 'ada@b.com', 3);
    addUser.run('auth-4', 'Bob', 'bob@b.com', 4);
    const addSession = world.raw.prepare(
      'INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, 9, ?, 1, 1, ?)',
    );
    addSession.run('s-3', 't-3', 'auth-3');
    addSession.run('s-4', 't-4', 'auth-4');
    await sessions.endAllSessions(3);
    const left = world.raw.prepare('SELECT id FROM session').all();
    expect(left).toEqual([{ id: 's-4' }]);
  });
});
