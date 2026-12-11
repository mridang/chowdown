/**
 * @packageDocumentation
 *
 * The combined schema: the tables of every module, plus the recipe tables that
 * move to their own modules in a later step. Hand-written SQL migrations stay
 * authoritative; this file mirrors them so Drizzle can type the queries.
 */

import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

import { users } from '@/domain/modules/identity/schema';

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
export {
  oauthAssertions,
  oauthClients,
  oauthCodes,
  oauthGrants,
  oauthTokens,
} from '@/domain/modules/oauth/schema';

/**
 * A recipe cached from the user's Drive "Recipes" folder, keyed by its Drive
 * file id. Drive is the source of truth; this table is a read cache so the
 * recipe list renders instantly and the headless MCP endpoint can answer
 * without a live Drive round-trip.
 *
 * `modified_time` mirrors Drive's `modifiedTime` and drives incremental
 * re-sync: a folder scan re-fetches only files whose Drive time is newer than
 * the cached one. `parse_error` is set when the `.cook` file fails to parse,
 * so a corrupted recipe surfaces as "couldn't parse" instead of being dropped
 * or breaking the list.
 */
export const recipes = sqliteTable(
  'recipes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    user_id: integer('user_id').references(() => users.id),
    drive_file_id: text('drive_file_id').notNull().unique(),
    name: text('name').notNull(),
    title: text('title'),
    source: text('source').notNull(),
    modified_time: text('modified_time'),
    parse_error: text('parse_error'),
    /** Curated taxonomy tags as JSON: `{ facet: string[] }` (see taxonomy.ts). */
    tags: text('tags'),

    /**
     * The normalised `>> source:` address, for finding a recipe already
     * imported from a link. Null: not worked out yet; empty: it has none.
     */
    source_url: text('source_url'),

    /**
     * When the recipe's embedding was stored; null when it has none. Kept in
     * step with the embeddings table in the same batch (migration 0020).
     */
    embedded_at: text('embedded_at'),
    /** 1 once the recipe's photo addresses are in `recipe_images` (migration 0021). */
    images_indexed: integer('images_indexed').notNull().default(0),
    first_opened_at: text('first_opened_at').notNull(),
    last_opened_at: text('last_opened_at').notNull(),
  },
  (table) => [
    // Every "all recipes for this user" read, in name order (migration 0019).
    index('idx_recipes_user_name').on(table.user_id, table.name),
    // A recipe belongs to one user and one Drive file; upserts conflict on
    // this pair so one person's sync can never overwrite another's row.
    uniqueIndex('idx_recipes_user_file').on(table.user_id, table.drive_file_id),
    index('idx_recipes_user_source_url_name').on(
      table.user_id,
      table.source_url,
      table.name,
    ),
    // The recipes still waiting for an embedding, in name order (migration 0020).
    index('idx_recipes_unembedded')
      .on(table.user_id, table.name)
      .where(sql`embedded_at is null and parse_error is null`),
    // The recipes whose photos are not in recipe_images yet (migration 0021).
    index('idx_recipes_images_unindexed')
      .on(table.user_id)
      .where(sql`images_indexed = 0`),
  ],
);

/**
 * The photo addresses a recipe lists in `>> images:`, one row each, so the
 * image proxy can check ownership by index. Kept in step with the recipe's
 * text in the same batch that writes it (migration 0021).
 */
export const recipeImages = sqliteTable(
  'recipe_images',
  {
    user_id: integer('user_id').notNull(),
    drive_file_id: text('drive_file_id').notNull(),
    url: text('url').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.user_id, table.drive_file_id, table.url],
    }),
    index('idx_recipe_images_url').on(table.user_id, table.url),
  ],
);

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

/**
 * A user's recipe import: pasted links/text turned into drafts, readable and
 * deletable as a resource. `items` is a JSON array (see recipe_imports in the
 * migration).
 */
export const recipeImports = sqliteTable(
  'recipe_imports',
  {
    id: text('id').primaryKey(),
    user_id: integer('user_id').notNull(),
    status: text('status').notNull(),
    items: text('items').notNull(),
    /** How many drafts `items` holds; null means count them (migration 0013). */
    item_count: integer('item_count'),
    created_at: text('created_at').notNull(),
  },
  (table) => [
    index('idx_recipe_imports_user').on(table.user_id, table.created_at),
    index('idx_recipe_imports_created').on(table.created_at),
  ],
);
