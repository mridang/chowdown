/**
 * @packageDocumentation
 *
 * The table the search module owns. Hand-written SQL migrations stay
 * authoritative; this file mirrors them so Drizzle can type the queries.
 */

import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/**
 * Embedding cache for semantic search. One row per recipe (keyed by Drive file
 * id), stamped with the file's `modified_time` so we only re-embed on change.
 * `vector` is the embedding as a JSON array of floats.
 */
export const embeddings = sqliteTable(
  'embeddings',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    title: text('title').notNull(),
    modified_time: text('modified_time'),
    vector: text('vector').notNull(),
    /** Precomputed nearest recipes: JSON `[{ id, title }]` (see `pure/search/similar`). */
    similar: text('similar'),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.drive_file_id] })],
);
