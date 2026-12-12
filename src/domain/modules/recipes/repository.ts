/**
 * @packageDocumentation
 *
 * The queries on the tables the recipes module owns: `recipes` (the cache of
 * the recipe files), `recipe_images` (the photo addresses each recipe lists)
 * and `recipe_imports` (the drafts an import produced). {@link RecipeRepository}
 * and {@link ImportRepository} each take the database in their constructor and
 * touch nothing outside these three tables.
 */

import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { mapSequentially } from '@/domain/pure/async';
import {
  normalizeSourceUrl,
  parseRecipe,
  sourceUrlOf,
} from '@/domain/pure/cooklang';
import { compareCodeUnits } from '@/domain/pure/format';
import { recipeImageUrls } from '@/domain/pure/recipe/media';
import { chunked } from '@/domain/pure/util/chunk';
import { IMPORT_RETENTION_DAYS, MAX_IMPORTS_PER_USER } from './model';
import { recipeImages, recipeImports, recipes } from './schema';
import type {
  ImportItem,
  NewRecipe,
  Recipe,
  RecipeImport,
  RecipeImportListing,
  SyncRecipeRow,
  UnembeddedRecipe,
} from './model';
import type { Database } from '@/lib/cloudflare';

/** Anything `db.batch` accepts. */
type Statement = Parameters<Database['batch']>[0][number];

/** Statements per D1 batch when filling in `source_url` or indexing images. */
const BACKFILL_BATCH = 50;
const INDEX_BATCH = 48;

/** The value for `recipes.source_url`: the normalised `>> source:` address, or '' when there is none (null means "not worked out yet"). */
const indexedSourceUrl = (source: string): string => {
  const url = sourceUrlOf(source);
  return url === undefined ? '' : normalizeSourceUrl(url);
};

/** Run statements in batches of `size`, one batch after the other. */
const runBatches = async (
  db: Database,
  statements: readonly Statement[],
  size: number,
): Promise<void> => {
  await mapSequentially(chunked(statements, size), async ([first, ...rest]) => {
    if (first) {
      await db.batch([first, ...rest]);
    }
  });
};

/** The user's recipe whose indexed source address is `sourceUrl`; the first by name wins when a link was imported twice. */
const recipeWithSourceUrl = async (
  db: Database,
  userId: number,
  sourceUrl: string,
): Promise<Recipe | undefined> => {
  const [row] = await db
    .select()
    .from(recipes)
    .where(and(eq(recipes.user_id, userId), eq(recipes.source_url, sourceUrl)))
    .orderBy(asc(recipes.name))
    .limit(1);
  return row;
};

/** Work out `source_url` for rows that lack it; returns how many it filled in. */
const backfillSourceUrls = async (
  db: Database,
  userId: number,
): Promise<number> => {
  const legacy = await db
    .select({ id: recipes.drive_file_id, source: recipes.source })
    .from(recipes)
    .where(and(eq(recipes.user_id, userId), isNull(recipes.source_url)));
  const statements = legacy.map((row) =>
    db
      .update(recipes)
      .set({ source_url: indexedSourceUrl(row.source) })
      .where(
        and(eq(recipes.user_id, userId), eq(recipes.drive_file_id, row.id)),
      ),
  );
  await runBatches(db, statements, BACKFILL_BATCH);
  return legacy.length;
};

/** Reads and writes the `recipes` and `recipe_images` tables. */
export class RecipeRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * The statements that forget one recipe in this module: its row and its photo
   * addresses. A workflow runs them in one batch with the statements that clear
   * the rest of the cache, so the whole clear is one round trip. The recipe row
   * carries `embedded_at`, so deleting it clears that too.
   */
  static deleteStatements(db: Database, userId: number, driveFileId: string) {
    return [
      db
        .delete(recipes)
        .where(
          and(
            eq(recipes.user_id, userId),
            eq(recipes.drive_file_id, driveFileId),
          ),
        ),
      db
        .delete(recipeImages)
        .where(
          and(
            eq(recipeImages.user_id, userId),
            eq(recipeImages.drive_file_id, driveFileId),
          ),
        ),
    ] as const;
  }

  /**
   * The cached recipes to drop after a sync: those whose file is not in the
   * folder listing (`keep`) and that the sync did not just touch. A recipe saved
   * while the sync ran is newer than `since` and must not be mistaken for a file
   * deleted in Drive.
   */
  static staleIds(
    cached: readonly Readonly<{ id: string; seenAt: string }>[],
    keep: ReadonlySet<string>,
    since: string,
  ): readonly string[] {
    return cached
      .values()
      .filter(
        (row) => !keep.has(row.id) && compareCodeUnits(row.seenAt, since) < 0,
      )
      .map((row) => row.id)
      .toArray();
  }

  /**
   * The statements that make a recipe's `recipe_images` rows exactly the photos
   * its text lists: drop its rows, then add one per address in a single
   * statement. Run them in the same batch as the write of the recipe row.
   */
  static imageStatements(
    db: Database,
    userId: number,
    driveFileId: string,
    name: string,
    source: string,
  ): readonly Statement[] {
    const urls = recipeImageUrls(parseRecipe(source, name));
    return [
      db
        .delete(recipeImages)
        .where(
          and(
            eq(recipeImages.user_id, userId),
            eq(recipeImages.drive_file_id, driveFileId),
          ),
        ),
      ...(urls.length === 0
        ? []
        : [
            db
              .insert(recipeImages)
              .select(
                sql`select ${userId}, ${driveFileId}, value from json_each(${JSON.stringify(urls)}) where true`,
              )
              .onConflictDoNothing(),
          ]),
    ];
  }

  /**
   * Insert or update a cached recipe together with its photo addresses in one
   * batch, so they cannot disagree. The conflict target is the owner and the
   * Drive file id together, so a row is only ever updated by the person it
   * belongs to; if another person holds the same Drive file id the table's older
   * global uniqueness rule refuses the insert and this throws, rather than
   * replacing the first person's text. The first-opened stamp is set only on
   * insert.
   */
  async upsert(input: NewRecipe): Promise<void> {
    const timestamp = new Date().toISOString();
    const [first, ...rest] = [
      this.db
        .insert(recipes)
        .values({
          user_id: input.user_id,
          drive_file_id: input.drive_file_id,
          name: input.name,
          title: input.title ?? null,
          source: input.source,
          modified_time: input.modified_time ?? null,
          parse_error: input.parse_error ?? null,
          tags: input.tags ?? null,
          source_url: indexedSourceUrl(input.source),
          images_indexed: 1,
          first_opened_at: input.added_at ?? timestamp,
          last_opened_at: timestamp,
        })
        .onConflictDoUpdate({
          target: [recipes.user_id, recipes.drive_file_id],
          set: {
            name: input.name,
            title: input.title ?? null,
            source: input.source,
            modified_time: input.modified_time ?? null,
            parse_error: input.parse_error ?? null,
            tags: input.tags ?? null,
            source_url: indexedSourceUrl(input.source),
            images_indexed: 1,
            last_opened_at: timestamp,
          },
        }),
      ...RecipeRepository.imageStatements(
        this.db,
        input.user_id,
        input.drive_file_id,
        input.name,
        input.source,
      ),
    ];
    await this.db.batch([first, ...rest]);
  }

  /** All cached recipes for a user, by name. */
  async listByUser(userId: number): Promise<readonly Recipe[]> {
    return this.db
      .select()
      .from(recipes)
      .where(eq(recipes.user_id, userId))
      .orderBy(asc(recipes.name));
  }

  /**
   * What a Drive sync needs to know about each cached recipe: file, last
   * modified, stored tags and last seen, without the text. One read serves both
   * the tag index and the prune. Served by `idx_recipes_user_name`.
   */
  async listCachedRows(userId: number): Promise<readonly SyncRecipeRow[]> {
    return this.db
      .select({
        drive_file_id: recipes.drive_file_id,
        modified_time: recipes.modified_time,
        tags: recipes.tags,
        last_opened_at: recipes.last_opened_at,
      })
      .from(recipes)
      .where(eq(recipes.user_id, userId));
  }

  /**
   * Up to `limit` recipes that can be embedded but have no embedding yet, in
   * name order. The partial index `idx_recipes_unembedded` holds only those
   * rows, so when everything is embedded this reads nothing.
   */
  async listUnembedded(
    userId: number,
    limit: number,
  ): Promise<readonly UnembeddedRecipe[]> {
    return this.db
      .select({
        drive_file_id: recipes.drive_file_id,
        name: recipes.name,
        source: recipes.source,
        modified_time: recipes.modified_time,
      })
      .from(recipes)
      .where(
        and(
          eq(recipes.user_id, userId),
          isNull(recipes.embedded_at),
          isNull(recipes.parse_error),
        ),
      )
      .orderBy(asc(recipes.name))
      .limit(limit);
  }

  /** One cached recipe by its Drive file id. */
  async findByFileId(
    userId: number,
    driveFileId: string,
  ): Promise<Recipe | undefined> {
    const [row] = await this.db
      .select()
      .from(recipes)
      .where(
        and(
          eq(recipes.user_id, userId),
          eq(recipes.drive_file_id, driveFileId),
        ),
      )
      .limit(1);
    return row;
  }

  /**
   * The cached recipe the user already imported from `url`, matched on the
   * `>> source:` line while ignoring `www.`, query strings and trailing slashes,
   * so a re-import can return it instead of saving a duplicate. This is an
   * index lookup on `source_url`; rows that predate the column are filled in the
   * first time a lookup misses.
   */
  async findBySourceUrl(
    userId: number,
    url: string,
  ): Promise<Recipe | undefined> {
    const want = normalizeSourceUrl(url);
    const hit = await recipeWithSourceUrl(this.db, userId, want);
    if (hit) {
      return hit;
    }
    return (await backfillSourceUrls(this.db, userId)) > 0
      ? recipeWithSourceUrl(this.db, userId, want)
      : undefined;
  }

  /**
   * Drop the cached recipes whose Drive file is gone from the folder, so a
   * recipe deleted in Drive leaves the grid. Deletes a few ids at a time (D1
   * limits a statement's parameters) and leaves anything newer than `since`
   * alone, see {@link RecipeRepository.staleIds}.
   *
   * @param cached - the user's rows if the caller has just read them
   */
  async deleteNotIn(
    userId: number,
    keepFileIds: readonly string[],
    since: string,
    cached?: readonly SyncRecipeRow[],
  ): Promise<void> {
    const known = cached ?? (await this.listCachedRows(userId));
    const stale = RecipeRepository.staleIds(
      known.map((row) => ({
        id: row.drive_file_id,
        seenAt: row.last_opened_at,
      })),
      new Set(keepFileIds),
      since,
    );
    await mapSequentially(chunked(stale), async (ids) => {
      await this.db.batch([
        this.db
          .delete(recipes)
          .where(
            and(
              eq(recipes.user_id, userId),
              inArray(recipes.drive_file_id, ids),
            ),
          ),
        this.db
          .delete(recipeImages)
          .where(
            and(
              eq(recipeImages.user_id, userId),
              inArray(recipeImages.drive_file_id, ids),
            ),
          ),
      ]);
    });
  }

  /** Forget one recipe's row and photo addresses in one batch. */
  async delete(userId: number, driveFileId: string): Promise<void> {
    await this.db.batch([
      ...RecipeRepository.deleteStatements(this.db, userId, driveFileId),
    ]);
  }

  /**
   * Fill in `recipe_images` for the person's recipes that are not indexed yet
   * (cached before the table existed, or written by the previous release during
   * a deploy). Returns how many were indexed; in the steady state it is one read
   * of an empty partial index. Each recipe's statements only apply while it is
   * still unindexed, so a write that lands between the read and the batch is
   * never overwritten with older addresses.
   */
  async indexImages(userId: number): Promise<number> {
    const pending = await this.db
      .select({
        id: recipes.drive_file_id,
        name: recipes.name,
        source: recipes.source,
      })
      .from(recipes)
      .where(
        and(eq(recipes.user_id, userId), sql`${recipes.images_indexed} = 0`),
      );
    const statements = pending.flatMap((row): Statement[] => {
      const urls = recipeImageUrls(parseRecipe(row.source, row.name));
      const unindexed = sql`exists (select 1 from recipes where user_id = ${userId} and drive_file_id = ${row.id} and images_indexed = 0)`;
      return [
        this.db
          .delete(recipeImages)
          .where(
            and(
              eq(recipeImages.user_id, userId),
              eq(recipeImages.drive_file_id, row.id),
              unindexed,
            ),
          ),
        ...(urls.length === 0
          ? []
          : [
              this.db
                .insert(recipeImages)
                .select(
                  sql`select ${userId}, ${row.id}, value from json_each(${JSON.stringify(urls)}) where ${unindexed}`,
                )
                .onConflictDoNothing(),
            ]),
        this.db
          .update(recipes)
          .set({ images_indexed: 1 })
          .where(
            and(
              eq(recipes.user_id, userId),
              eq(recipes.drive_file_id, row.id),
              sql`${recipes.images_indexed} = 0`,
            ),
          ),
      ];
    });
    await runBatches(this.db, statements, INDEX_BATCH);
    return pending.length;
  }

  /** Whether one of the person's indexed recipes lists `url` (one covering-index probe). */
  async hasImage(userId: number, url: string): Promise<boolean> {
    const rows = await this.db
      .select({ one: sql<number>`1` })
      .from(recipeImages)
      .where(and(eq(recipeImages.user_id, userId), eq(recipeImages.url, url)))
      .limit(1);
    return rows.length > 0;
  }
}

/** The drafts stored in a row's `items` column. */
const itemsOf = (json: string): readonly ImportItem[] => {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? (parsed as readonly ImportItem[]) : [];
};

/** The import a stored row stands for. */
const toImport = (
  row: Readonly<typeof recipeImports.$inferSelect>,
): RecipeImport => ({
  id: row.id,
  status: 'COMPLETED',
  created_at: row.created_at,
  items: itemsOf(row.items),
});

/** The moment before which a draft import has outlived its retention. */
const retentionCutoff = (now: Date): string =>
  new Date(
    now.getTime() - IMPORT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

/** Reads and writes the `recipe_imports` table. */
export class ImportRepository {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Store a finished import and, in the same round trip, drop the person's
   * expired and surplus imports, so storage per person stays bounded without a
   * scheduled job.
   */
  async create(
    userId: number,
    items: readonly ImportItem[],
  ): Promise<RecipeImport> {
    const created = new Date();
    const row = {
      id: crypto.randomUUID(),
      user_id: userId,
      status: 'COMPLETED',
      items: JSON.stringify(items),
      item_count: items.length,
      created_at: created.toISOString(),
    };
    const cutoff = retentionCutoff(created);
    await this.db.batch([
      this.db.insert(recipeImports).values(row),
      this.db
        .delete(recipeImports)
        .where(
          and(
            eq(recipeImports.user_id, userId),
            or(
              lt(recipeImports.created_at, cutoff),
              sql`${recipeImports.id} not in (select ${recipeImports.id} from ${recipeImports} where ${recipeImports.user_id} = ${userId} order by ${recipeImports.created_at} desc limit ${MAX_IMPORTS_PER_USER})`,
            ),
          ),
        ),
    ]);
    return toImport(row);
  }

  /**
   * Delete every person's imports older than the retention period. For the
   * scheduled sweep, which also reaches people who stopped importing. Returns
   * how many were deleted.
   */
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const result = await this.db
      .delete(recipeImports)
      .where(lt(recipeImports.created_at, retentionCutoff(now)))
      .run();
    return result.meta.changes;
  }

  /** One of the user's imports. */
  async get(userId: number, id: string): Promise<RecipeImport | undefined> {
    const [row] = await this.db
      .select()
      .from(recipeImports)
      .where(and(eq(recipeImports.user_id, userId), eq(recipeImports.id, id)))
      .limit(1);
    return row ? toImport(row) : undefined;
  }

  /** All of the user's imports with their drafts, newest first. */
  async list(userId: number): Promise<readonly RecipeImport[]> {
    const rows = await this.db
      .select()
      .from(recipeImports)
      .where(eq(recipeImports.user_id, userId))
      .orderBy(desc(recipeImports.created_at));
    return rows.map((row) => toImport(row));
  }

  /**
   * The user's imports without their drafts, newest first. The count is the
   * stored `item_count` (counted in the database for an import saved before
   * that column existed), so listing never carries every draft's text.
   */
  async summaries(userId: number): Promise<readonly RecipeImportListing[]> {
    const rows = await this.db
      .select({
        id: recipeImports.id,
        created_at: recipeImports.created_at,
        item_count: sql<number>`coalesce(${recipeImports.item_count}, case when json_valid(${recipeImports.items}) then json_array_length(${recipeImports.items}) else 0 end)`,
      })
      .from(recipeImports)
      .where(eq(recipeImports.user_id, userId))
      .orderBy(desc(recipeImports.created_at));
    return rows.map((row): RecipeImportListing => ({
      ...row,
      status: 'COMPLETED',
    }));
  }

  /** Delete one of the user's imports; false if there was none. */
  async delete(userId: number, id: string): Promise<boolean> {
    const result = await this.db
      .delete(recipeImports)
      .where(and(eq(recipeImports.user_id, userId), eq(recipeImports.id, id)))
      .run();
    return result.meta.changes > 0;
  }
}
