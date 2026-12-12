import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { getDatabase } from '@/domain/db/client';
import { SessionRepository, SessionService } from '@/domain/modules/session';
import { openWorld } from '../../../app/api/world';
import { insertUser } from '../../../fixtures/session-fixture';
import type { World } from '../../../app/api/world';

const collator = new Intl.Collator();

describe('SessionService', () => {
  let world: World;
  let service: SessionService;

  beforeEach(() => {
    world = openWorld();
    service = new SessionService(new SessionRepository(getDatabase()));
  });

  afterEach(async () => {
    await world.close();
  });

  it('names the sign-in tables Better Auth is configured with', () => {
    expect(Object.keys(service.tables).toSorted(collator.compare)).toEqual([
      'account',
      'jwks',
      'session',
      'user',
      'verification',
    ]);
  });

  it('finds the sign-in ids of a person and ends their sessions', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    world.raw
      .prepare(
        'INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, NULL, 1, 1, ?)',
      )
      .run('auth-3', 'Ada', 'ada@b.com', 3);
    world.raw
      .prepare(
        'INSERT INTO session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, 9, ?, 1, 1, ?)',
      )
      .run('s-3', 't-3', 'auth-3');
    expect(await service.authUserIdsOf(3)).toEqual(['auth-3']);
    await service.endAll(3);
    expect(world.raw.prepare('SELECT id FROM session').all()).toEqual([]);
  });
});
