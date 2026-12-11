import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { getDatabase } from '@/domain/db/client';
import { UserRepository } from '@/domain/modules/identity';
import { openWorld } from '../../../app/api/world';
import { insertUser } from './session-fixture';
import type { World } from '../../../app/api/world';

let world: World;
let users: UserRepository;

beforeEach(() => {
  world = openWorld();
  users = new UserRepository(getDatabase());
});

afterEach(async () => {
  await world.close();
});

describe('UserRepository', () => {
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
