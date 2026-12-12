import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { getDatabase } from '@/domain/db/client';
import { UserRepository } from '@/domain/modules/identity';
import { isObject } from '@/domain/pure/http/api/json';
import { openWorld } from '../../../app/api/world';
import { fakeDb, firstArgOf } from '../../../fixtures/db/fake-db';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import { insertUser } from '../../../fixtures/session-fixture';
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

  it('finds the sign-in ids of a person, and nothing for one who never signed in', async () => {
    insertUser(world.raw, { id: 3, email: 'ada@b.com' });
    world.raw
      .prepare(
        'INSERT INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, NULL, 1, 1, ?)',
      )
      .run('auth-3', 'Ada', 'ada@b.com', 3);
    expect(await users.authUserIdsOf(3)).toEqual(['auth-3']);
    expect(await users.authUserIdsOf(99)).toEqual([]);
  });
});
