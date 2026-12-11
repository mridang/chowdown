import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import {
  authenticate,
  mayFetch,
  signatureFor,
  signatureValid,
} from '@/domain/images/access';
import { APP_MIGRATIONS } from '../../fixtures/db/migrations';
import {
  installCloudflareContext,
  sqliteD1,
} from '../../fixtures/db/sqlite-d1';
import type { DatabaseSync } from 'node:sqlite';

/** Who is signed in; null means nobody. Injected in place of the session cookie. */
interface SessionState {
  uid: number | null;
}

const session: SessionState = { uid: 7 };
const sessionUid = async (): Promise<number | null> => session.uid;

const PHOTO = 'https://photos.example.org/soup.jpg';
const UNLISTED = 'https://photos.example.org/unlisted.jpg';
const LOGO = 'https://apps.example.org/logo.png';

let raw: DatabaseSync;
let restore: () => void;

beforeEach(() => {
  session.uid = 7;
  const made = sqliteD1(...APP_MIGRATIONS);
  raw = made.raw;
  restore = installCloudflareContext(made.d1);
  raw.exec(
    `INSERT INTO oauth_client (id, client_id, name, redirect_uris, icon) VALUES ('https://apps.example.org/c.json', 'https://apps.example.org/c.json', 'App', '[]', '${LOGO}')`,
  );
  raw.exec(
    "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (7, 's7', 'a@b.c', 't', 't'), (8, 's8', 'd@e.f', 't', 't')",
  );
  raw.exec(
    "INSERT INTO user (id, name, email, email_verified, created_at, updated_at, app_user_id) VALUES ('u7', 'A', 'a@b.c', 1, 0, 0, 7), ('u8', 'D', 'd@e.f', 1, 0, 0, 8)",
  );
  const insert = raw.prepare(
    "INSERT INTO recipes (user_id, drive_file_id, name, source, first_opened_at, last_opened_at) VALUES (?, ?, ?, ?, 't', 't')",
  );
  insert.run(
    7,
    'f1',
    'Soup.cook',
    `>> title: Soup\n>> images: ${PHOTO}\n\nBoil.`,
  );
  insert.run(
    8,
    'f2',
    'Stew.cook',
    `>> title: Stew\n>> images: ${UNLISTED}\n\nBoil.`,
  );
});

afterEach(() => {
  restore();
});

describe('authenticate', () => {
  it('lets a signed-in person go on', async () => {
    expect(await authenticate(undefined, sessionUid)).toBeUndefined();
  });

  it('answers 401 when nobody is signed in', async () => {
    session.uid = null;
    const res = await authenticate(undefined, sessionUid);
    expect(res?.status).toBe(401);
  });
});

describe('mayFetch', () => {
  it('lets a person have a photo one of their recipes lists', async () => {
    expect(await mayFetch(PHOTO, sessionUid)).toBe(true);
  });

  it('refuses a photo none of their recipes lists', async () => {
    expect(await mayFetch(UNLISTED, sessionUid)).toBe(false);
  });

  it("refuses a photo only someone else's recipe lists", async () => {
    session.uid = 8;
    expect(await mayFetch(PHOTO, sessionUid)).toBe(false);
  });

  it('lets a person have the logo of an app they have connected', async () => {
    raw.exec(
      "INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g1', 'https://apps.example.org/c.json', 'u7', '[\"r\"]', '[\"recipes:read\"]', 1, 1)",
    );
    expect(await mayFetch(LOGO, sessionUid)).toBe(true);
    session.uid = 8;
    expect(await mayFetch(LOGO, sessionUid)).toBe(false);
  });

  it('refuses the logo of an app they have not connected, or have disconnected', async () => {
    expect(await mayFetch(LOGO, sessionUid)).toBe(false);
    raw.exec(
      "INSERT INTO oauth_consent (id, client_id, user_id, resources, scopes, created_at, updated_at) VALUES ('g1', 'https://apps.example.org/c.json', 'u7', '[\"r\"]', '[\"recipes:read\"]', 1, 1)",
    );
    raw.exec("DELETE FROM oauth_consent WHERE id = 'g1'");
    expect(await mayFetch(LOGO, sessionUid)).toBe(false);
  });

  it('refuses everything when nobody is signed in', async () => {
    session.uid = null;
    expect(await mayFetch(PHOTO, sessionUid)).toBe(false);
  });
});

describe('signatures', () => {
  it('are not used: who may ask is decided by the recipes', async () => {
    expect(signatureFor()).toBeUndefined();
    await expect(signatureValid()).resolves.toBe(true);
  });
});
