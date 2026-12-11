/**
 * @packageDocumentation
 *
 * The combined schema: the tables of every module, plus the embeddings table, which
 * moves with the search module. Hand-written SQL migrations stay
 * authoritative; this file mirrors them so Drizzle can type the queries.
 */

import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  users,
  verification,
} from '@/domain/modules/identity/schema';
export { favourites } from '@/domain/modules/favourites/schema';
export {
  recipeImages,
  recipeImports,
  recipes,
} from '@/domain/modules/recipes/schema';
export {
  oauthAssertions,
  oauthClients,
  oauthCodes,
  oauthGrants,
  oauthTokens,
} from '@/domain/modules/oauth/schema';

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
    /** Precomputed nearest recipes: JSON `[{ id, title }]` (see similar.ts). */
    similar: text('similar'),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.drive_file_id] })],
);
