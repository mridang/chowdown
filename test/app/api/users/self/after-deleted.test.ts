import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { afterAccountDeleted } from '@/app/api/users/self/after-deleted';
import { services } from '@/domain/services';
import { getDatabase } from '@/domain/db/client';
import { UserRepository } from '@/domain/modules/identity';

import { addRecipe, fakeGoogle, openWorld, signIn } from '../../world';
import { settleBackground } from '../../../../fixtures/db/sqlite-d1';
import type { GoogleFake, World } from '../../world';
import type { User } from '@/domain/modules/identity';

let world: World;
let google: GoogleFake;
let person: User;

beforeEach(async () => {
  world = openWorld();
  const uid = await signIn(world, { drive: true });
  addRecipe(world, uid, 'f1', '>> title: A\n');
  google = fakeGoogle({ f1: { name: 'A.cook', content: '>> title: A\n' } });
  const found = await new UserRepository(getDatabase()).findById(uid);
  if (!found) {
    throw new Error('the person was not signed in');
  }
  person = found;
});

afterEach(async () => world.close());

/** Delete-time tidying for the person, with its background work finished. */
async function tidy(): Promise<void> {
  afterAccountDeleted(person);
  await settleBackground();
}

/** How many times Google was asked for an access token. */
const tokenRequests = () =>
  google.requests.filter((r) => r.includes('oauth2.googleapis.com/token'))
    .length;

describe('afterAccountDeleted', () => {
  it('gives the Drive login back to Google', async () => {
    await tidy();
    expect(google.requests).toContain(
      'POST https://oauth2.googleapis.com/revoke',
    );
  });

  it("leaves the person's files in their own Google Drive alone", async () => {
    await tidy();
    expect(google.files.has('f1')).toBe(true);
  });

  it("changes nothing in the person's Google Drive", async () => {
    await tidy();
    expect(google.requests.some((r) => r.startsWith('PATCH'))).toBe(false);
  });

  it('forgets the Google access token it held for the person', async () => {
    await services().drive.accessTokenFor(person);
    await tidy();
    await services().drive.accessTokenFor(person);
    expect(tokenRequests()).toBe(2);
  });
});
