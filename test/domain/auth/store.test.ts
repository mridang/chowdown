import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import {
  getSessionEpoch,
  getUserById,
  bumpSessionEpoch,
} from '@/domain/auth/store';
import { openWorld } from '../../app/api/world';
import { insertUser } from './session-fixture';
import type { World } from '../../app/api/world';

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => {
  await world.close();
});

describe('the users store', () => {
  it('loads a person by id, and nobody for an unknown id', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    const ada = await getUserById(3);
    expect(ada?.email).toBe('ada@b.com');
    expect(await getUserById(99)).toBeUndefined();
  });

  it('reads the epoch, and moves it on when everything is ended', async () => {
    insertUser(world.raw, { id: 3, session_epoch: 2 });
    expect(await getSessionEpoch(3)).toBe(2);
    await bumpSessionEpoch(3);
    expect(await getSessionEpoch(3)).toBe(3);
    expect(await getSessionEpoch(99)).toBeUndefined();
  });
});
