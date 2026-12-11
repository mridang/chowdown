import { generateKeyBase64 } from '@/domain/crypto';
import { appAuth } from '@/domain/auth/better-auth';
import { SESSION_SECRET } from './auth-test-kit';
import type { DatabaseSync } from 'node:sqlite';

/**
 * The cookie Better Auth sets for a session. Its base URL is https, so the name
 * carries the `__Secure-` prefix, as it does in production.
 */
export const SESSION_COOKIE_NAME = '__Secure-better-auth.session_token';

/** The bindings and secrets a Worker would have, for `installCloudflareContext`. */
export function testEnv() {
  return {
    SESSION_SECRET,
    TOKEN_ENCRYPTION_KEY: generateKeyBase64(),
    GOOGLE_OAUTH_CLIENT_ID: 'client-id',
    GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
    // Embedding runs in the background after a write; a canned vector keeps it quiet.
    AI: { run: async () => ({ data: [[0.1, 0.2, 0.3]] }) },
  };
}

/** Insert a user row and return its id. */
export function insertUser(
  raw: DatabaseSync,
  fields: Readonly<{
    id?: number;
    email?: string;
    refresh_token_enc?: string | null;
    recipes_folder_id?: string | null;
    session_epoch?: number;
    google_sub?: string;
  }> = {},
): number {
  const id = fields.id ?? 1;
  raw
    .prepare(
      "INSERT INTO users (id, google_sub, email, refresh_token_enc, recipes_folder_id, session_epoch, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'n', 'n')",
    )
    .run(
      id,
      fields.google_sub ?? `sub-${id}`,
      fields.email ?? 'a@b.com',
      fields.refresh_token_enc ?? null,
      fields.recipes_folder_id ?? null,
      fields.session_epoch ?? 0,
    );
  return id;
}

/** The HMAC-SHA-256 of `value` under `secret`, base64 encoded, as Better Auth signs cookies. */
async function signature(value: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)),
  );
  return btoa(String.fromCharCode(...bytes));
}

/**
 * Sign a person in for a test: a Better Auth user linked to the app's row by
 * `app_user_id`, its Google account, and a live session, answered as the cookie
 * value the browser would send. Runs inside a test world (its database and
 * `SESSION_SECRET` are installed).
 *
 * @param raw - the database connection of the world
 * @param appUserId - the app's own user id the sign-in user is linked to
 * @param email - the email of the sign-in user
 * @returns the cookie value
 */
export async function signedSessionFor(
  raw: DatabaseSync,
  appUserId: number,
  email = 'a@b.com',
): Promise<string> {
  const authId = `auth-${appUserId}`;
  const now = Date.now();
  raw
    .prepare(
      'INSERT OR IGNORE INTO user (id, name, email, email_verified, image, created_at, updated_at, app_user_id) VALUES (?, ?, ?, 1, NULL, ?, ?, ?)',
    )
    .run(authId, email, email, now, now, appUserId);
  raw
    .prepare(
      "INSERT OR IGNORE INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, 'google', ?, ?, ?)",
    )
    .run(`google:sub-${appUserId}`, `sub-${appUserId}`, authId, now, now);
  const context = await appAuth().$context;
  const created = await context.internalAdapter.createSession(authId);
  if (!created) {
    throw new Error('the test session was not created');
  }
  const token = created.token;
  return encodeURIComponent(
    `${token}.${await signature(token, SESSION_SECRET)}`,
  );
}
