/**
 * @packageDocumentation
 *
 * The table the favourites module owns. Hand-written SQL migrations stay
 * authoritative; this file mirrors them so Drizzle can type the queries.
 */

import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/**
 * Favourites ("hearts"): one row per (user, recipe) the user has hearted,
 * keyed by the Drive file id. Stored here rather than in Drive so toggling a
 * heart is instant and so recipe popularity can be aggregated from D1.
 */
export const favourites = sqliteTable(
  'favourites',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    created_at: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.drive_file_id] })],
);
