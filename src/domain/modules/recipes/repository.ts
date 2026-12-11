/**
 * @packageDocumentation
 *
 * The tables the recipes module owns: `recipes` (the cache of the recipe
 * files), `recipe_images` (the photo addresses each recipe lists) and
 * `recipe_imports` (the drafts an import produced). The queries are the
 * functions of `recipes.ts`, `images.ts` and `imports.ts`; these classes bind
 * them to one database.
 */

import { hasIndexedImage, indexUnindexedRecipes } from './images';
import {
  createRecipeImport,
  deleteRecipeImport,
  getRecipeImport,
  listRecipeImportSummaries,
  listRecipeImports,
  purgeExpiredRecipeImports,
} from './imports';
import {
  deleteRecipesNotIn,
  findRecipeBySourceUrl,
  getRecipeByFileId,
  listRecipesByUser,
  listSyncRecipes,
  listUnembeddedRecipes,
  recipeDeleteStatements,
  upsertRecipe,
} from './recipes';
import type { ImportItem, RecipeImport, RecipeImportListing } from './model';
import type { Recipe, SyncRecipeRow, UnembeddedRecipe } from './recipes';
import type { Database } from '@/lib/cloudflare';

/** Reads and writes the `recipes` and `recipe_images` tables. */
export class RecipeRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /** Insert or update a cached recipe together with its photo addresses. */
  async upsert(input: Parameters<typeof upsertRecipe>[1]): Promise<void> {
    return upsertRecipe(this.db, input);
  }

  /** All cached recipes for a user, by name. */
  async listByUser(userId: number): Promise<readonly Recipe[]> {
    return listRecipesByUser(this.db, userId);
  }

  /** What a Drive sync needs to know about each cached recipe. */
  async listCachedRows(userId: number): Promise<readonly SyncRecipeRow[]> {
    return listSyncRecipes(this.db, userId);
  }

  /** Up to `limit` recipes that can be embedded but have no embedding yet. */
  async listUnembedded(
    userId: number,
    limit: number,
  ): Promise<readonly UnembeddedRecipe[]> {
    return listUnembeddedRecipes(this.db, userId, limit);
  }

  /** One cached recipe by its Drive file id. */
  async findByFileId(
    userId: number,
    driveFileId: string,
  ): Promise<Recipe | undefined> {
    return getRecipeByFileId(this.db, userId, driveFileId);
  }

  /** The cached recipe already imported from `url`, if any. */
  async findBySourceUrl(
    userId: number,
    url: string,
  ): Promise<Recipe | undefined> {
    return findRecipeBySourceUrl(this.db, userId, url);
  }

  /** Drop the cached recipes whose Drive file is gone and not just touched. */
  async deleteNotIn(
    userId: number,
    keepFileIds: readonly string[],
    since: string,
    cached?: readonly SyncRecipeRow[],
  ): Promise<void> {
    return deleteRecipesNotIn(this.db, userId, keepFileIds, since, cached);
  }

  /** Forget one recipe's row and photo addresses in one batch. */
  async delete(userId: number, driveFileId: string): Promise<void> {
    await this.db.batch([
      ...recipeDeleteStatements(this.db, userId, driveFileId),
    ]);
  }

  /** Index the photo addresses of recipes cached before the table existed. */
  async indexImages(userId: number): Promise<number> {
    return indexUnindexedRecipes(this.db, userId);
  }

  /** Whether one of the person's indexed recipes lists `url`. */
  async hasImage(userId: number, url: string): Promise<boolean> {
    return hasIndexedImage(this.db, userId, url);
  }
}

/** Reads and writes the `recipe_imports` table. */
export class ImportRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /** Store a finished import and prune the person's old ones. */
  async create(
    userId: number,
    items: readonly ImportItem[],
  ): Promise<RecipeImport> {
    return createRecipeImport(this.db, userId, items);
  }

  /** Delete every person's imports older than the retention period. */
  async purgeExpired(now?: Date): Promise<number> {
    return purgeExpiredRecipeImports(this.db, now);
  }

  /** One of the user's imports. */
  async get(userId: number, id: string): Promise<RecipeImport | undefined> {
    return getRecipeImport(this.db, userId, id);
  }

  /** All of the user's imports with their drafts, newest first. */
  async list(userId: number): Promise<readonly RecipeImport[]> {
    return listRecipeImports(this.db, userId);
  }

  /** The user's imports without their drafts, newest first. */
  async summaries(userId: number): Promise<readonly RecipeImportListing[]> {
    return listRecipeImportSummaries(this.db, userId);
  }

  /** Delete one of the user's imports; false if there was none. */
  async delete(userId: number, id: string): Promise<boolean> {
    return deleteRecipeImport(this.db, userId, id);
  }
}
