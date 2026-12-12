/**
 * @packageDocumentation
 *
 * The tables the recipes module owns. Hand-written SQL migrations stay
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
 *
 * Indexes: `idx_recipes_user_name` serves every "all recipes for this user"
 * read in name order (migration 0019); `idx_recipes_user_file` is unique so an
 * upsert conflicts on the user and file pair and one person's sync can never
 * overwrite another's row; `idx_recipes_unembedded` and
 * `idx_recipes_images_unindexed` are partial indexes of the recipes still
 * waiting for an embedding (migration 0020) or for their photos to be indexed
 * (migration 0021).
 */
export const recipes = sqliteTable(
  'recipes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    user_id: integer('user_id'),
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
    index('idx_recipes_user_name').on(table.user_id, table.name),
    uniqueIndex('idx_recipes_user_file').on(table.user_id, table.drive_file_id),
    index('idx_recipes_user_source_url_name').on(
      table.user_id,
      table.source_url,
      table.name,
    ),
    index('idx_recipes_unembedded')
      .on(table.user_id, table.name)
      .where(sql`embedded_at is null and parse_error is null`),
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
