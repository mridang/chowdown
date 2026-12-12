/**
 * @packageDocumentation
 *
 * The table identity owns: the app's `users` rows. Hand-written SQL migrations
 * stay authoritative; this file mirrors them so Drizzle can type the queries.
 */

import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/**
 * One row per signed-in Google account. `google_sub` is Google's stable,
 * opaque user id (the OpenID `sub` claim) — the real identity key, since an
 * email can be reassigned but `sub` never changes.
 *
 * `refresh_token_enc` holds the user's Drive OAuth refresh token, encrypted
 * at rest (AES-GCM, key held only as a Worker secret). It is what lets the
 * app act on the user's Drive — writing new recipes, re-reading edits —
 * without the user being present. `recipes_folder_id` is the Drive id of the
 * "Recipes" folder chowdown created in the user's Drive. Both are null until
 * the person connects Google Drive, a separate step after signing in; if the
 * token is later lost the folder id stays, which is how "reconnect" is told
 * apart from "connect".
 */
export const users = sqliteTable(
  'users',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    /**
     * Google's subject for people who signed in before Better Auth. Null for
     * people who signed up since; their Google account is in `account`.
     */
    google_sub: text('google_sub').unique(),
    email: text('email').notNull(),
    name: text('name'),
    picture: text('picture'),
    refresh_token_enc: text('refresh_token_enc'),
    recipes_folder_id: text('recipes_folder_id'),
    /** Preferred measurement system: 'metric' | 'us' | 'imperial' | null. */
    units: text('units'),

    /**
     * Which generation of sessions is valid. A session cookie carries the epoch
     * it was issued under and is honoured only while it equals this value, so
     * bumping it signs the person out everywhere at once (migration 0013).
     */
    session_epoch: integer('session_epoch').notNull().default(0),
    /** When a Drive sync for this person was last started (ISO), for throttling (migration 0014). */
    last_synced_at: text('last_synced_at'),
    /** Until when one request owns the embeddings backfill (ISO); null when none does (migration 0014). */
    backfill_lease_until: text('backfill_lease_until'),
    created_at: text('created_at').notNull(),
    updated_at: text('updated_at').notNull(),
  },
  (table) => [index('idx_users_email').on(sql`lower(${table.email})`)],
);
