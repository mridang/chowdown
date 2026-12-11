/**
 * @packageDocumentation
 *
 * Repository for the `recipes` table — the per-user read cache of the `.cook`
 * files in their Drive folder. Drive stays the source of truth; this cache is
 * what makes the recipe list render instantly and lets the headless MCP answer
 * without a live Drive round-trip. Rows are keyed by the Drive file id and
 * upserted during sync.
 */

import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import { normalizeSourceUrl, sourceUrlOf } from '@/domain/pure/cooklang';
import { compareCodeUnits } from '@/domain/pure/format';
import { chunked } from '@/domain/db/chunk';
import { replaceRecipeImages } from '@/domain/db/recipe-images';
import {
  embeddings,
  favourites,
  recipeImages,
  recipes,
} from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';

/** A full recipe row. */
export type Recipe = typeof recipes.$inferSelect;

/** Current time as an ISO-8601 string (the format every timestamp column uses). */
function now(): string {
  return new Date().toISOString();
}

/**
 * What goes in `recipes.source_url` for a recipe's source text: the normalised
 * address of its `>> source:` line, or the empty string when it has none. (Null
 * is reserved for "not worked out yet", which is how rows cached before the
 * column existed look.).
 */
function indexedSourceUrl(source: string): string {
  const url = sourceUrlOf(source);
  return url === undefined ? '' : normalizeSourceUrl(url);
}

/**
 * Insert or update a cached recipe, identified by its owner and its Drive file
 * id together. On first sight the `first_opened_at`/`last_opened_at` stamps are
 * set; on update only the content-derived fields and `last_opened_at` change.
 *
 * The conflict target is the pair, so a row is only ever updated by the person
 * it belongs to. If another person already holds the same Drive file id the
 * insert is refused by the table's older global uniqueness rule (kept so the
 * previous release still works) and throws, rather than quietly replacing the
 * first person's recipe text.
 */
export async function upsertRecipe(
  db: Database,
  input: Readonly<{
    user_id: number;
    drive_file_id: string;
    name: string;
    title?: string | null;
    source: string;
    modified_time?: string | null;
    parse_error?: string | null;
    /** Curated taxonomy tags as a JSON string (`{ facet: string[] }`). */
    tags?: string | null;

    /**
     * When the recipe was added, for a recipe first seen in the cache now: the
     * Drive file's creation time, so a file that has been in Drive for years
     * does not look new. Used only when the row is first inserted; defaults to now.
     */
    added_at?: string | null;
  }>,
): Promise<void> {
  const timestamp = now();
  // The recipe and its photo addresses go in one batch, so they cannot disagree.
  const [first, ...rest] = [
    db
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
    ...replaceRecipeImages(
      db,
      input.user_id,
      input.drive_file_id,
      input.name,
      input.source,
    ),
  ];
  await db.batch([first, ...rest]);
}

/** All cached recipes for a user, most-recently-modified-looking order by name. */
export async function listRecipesByUser(
  db: Database,
  userId: number,
): Promise<readonly Recipe[]> {
  return db.query.recipes.findMany({
    where: eq(recipes.user_id, userId),
    orderBy: (r, { asc: ascending }) => [ascending(r.name)],
  });
}

/** What a Drive sync needs to know about each cached recipe. */
export type SyncRecipeRow = Pick<
  Recipe,
  'drive_file_id' | 'modified_time' | 'tags' | 'last_opened_at'
>;

/**
 * The user's cached recipes as far as a Drive sync cares: which Drive file each
 * is, when it was last modified, its stored tags, and when it was last seen.
 * One read serves both the tag index (what needs re-reading) and the prune
 * (what is gone), where each used to read the user's recipes on its own. The
 * recipe text is left out. Served by `idx_recipes_user_name`.
 */
export async function listSyncRecipes(
  db: Database,
  userId: number,
): Promise<readonly SyncRecipeRow[]> {
  return db
    .select({
      drive_file_id: recipes.drive_file_id,
      modified_time: recipes.modified_time,
      tags: recipes.tags,
      last_opened_at: recipes.last_opened_at,
    })
    .from(recipes)
    .where(eq(recipes.user_id, userId));
}

/** What embedding a recipe needs. */
export type UnembeddedRecipe = Pick<
  Recipe,
  'drive_file_id' | 'name' | 'source' | 'modified_time'
>;

/**
 * Up to `limit` of the user's recipes that can be embedded but have no
 * embedding yet (`embedded_at` is empty and they parse), in name order. Served
 * by the partial index `idx_recipes_unembedded`, which holds only those rows,
 * so when everything is embedded it reads nothing, and otherwise only the rows
 * returned.
 */
export async function listUnembeddedRecipes(
  db: Database,
  userId: number,
  limit: number,
): Promise<readonly UnembeddedRecipe[]> {
  return db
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

/** Fetch one cached recipe for a user by its Drive file id. */
export async function getRecipeByFileId(
  db: Database,
  userId: number,
  driveFileId: string,
): Promise<Recipe | undefined> {
  return db.query.recipes.findFirst({
    where: and(
      eq(recipes.user_id, userId),
      eq(recipes.drive_file_id, driveFileId),
    ),
  });
}

/** Statements per D1 batch when filling in `source_url` (well under D1's limit). */
const BACKFILL_BATCH = 50;

/**
 * Work out `source_url` for the user's rows that do not have it yet: rows
 * cached before the column existed, or written by the previous release during
 * a deploy. Returns how many rows were filled in, so the caller knows whether
 * an earlier lookup could have missed one. Once a user's rows are all filled in
 * (the steady state) this is one indexed read that finds nothing.
 */
async function backfillSourceUrls(
  db: Database,
  userId: number,
): Promise<number> {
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
  // eslint-disable-next-line functional/no-loop-statements -- the batches must run one after another
  for (const [first, ...rest] of chunked(statements, BACKFILL_BATCH)) {
    // `batch` wants at least one statement; a chunk always has one.
    if (first) {
      await db.batch([first, ...rest]);
    }
  }
  return legacy.length;
}

/** The user's recipe whose indexed source address is `sourceUrl`, if any. */
async function recipeWithSourceUrl(
  db: Database,
  userId: number,
  sourceUrl: string,
): Promise<Recipe | undefined> {
  return db.query.recipes.findFirst({
    where: and(eq(recipes.user_id, userId), eq(recipes.source_url, sourceUrl)),
    // Stable when the same link was imported twice: the first by name wins,
    // as it did when this scanned the whole library in name order.
    orderBy: (r, { asc: ascending }) => [ascending(r.name)],
  });
}

/**
 * Find a cached recipe the user already imported from `url` (matched on the
 * `>> source:` line, ignoring `www.`, query strings and trailing slashes), so a
 * re-import can return the existing recipe instead of saving a duplicate.
 *
 * This is an index lookup on `source_url`, not a scan of the user's library.
 * Rows that predate the column are filled in the first time a lookup misses.
 */
export async function findRecipeBySourceUrl(
  db: Database,
  userId: number,
  url: string,
): Promise<Recipe | undefined> {
  const want = normalizeSourceUrl(url);
  const hit = await recipeWithSourceUrl(db, userId, want);
  if (hit) {
    return hit;
  }
  return (await backfillSourceUrls(db, userId)) > 0
    ? recipeWithSourceUrl(db, userId, want)
    : undefined;
}

/**
 * The cached recipes to drop after a sync: those whose file is no longer in the
 * folder listing (`keep`) AND that the sync did not just touch. A recipe saved
 * while the sync was running is newer than `since` (when the sync began) and
 * so is not in the listing it took earlier; it must not be mistaken for a file
 * deleted in Drive.
 */
export function staleRecipeIds(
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
 * Drop cached recipes whose Drive file no longer exists in the folder, so a
 * recipe deleted in Drive disappears from the grid instead of lingering. Works
 * out what to drop here and deletes it a few ids at a time (D1 limits the
 * parameters in a statement), and leaves anything newer than `since` alone (see
 * {@link staleRecipeIds}).
 * @param cached - The user's recipes if the caller has just read them (see
 * {@link listSyncRecipes}); read here when left out.
 */
export async function deleteRecipesNotIn(
  db: Database,
  userId: number,
  keepFileIds: readonly string[],
  since: string,
  cached?: readonly SyncRecipeRow[],
): Promise<void> {
  const known = cached ?? (await listSyncRecipes(db, userId));
  const stale = staleRecipeIds(
    known.map((row) => ({ id: row.drive_file_id, seenAt: row.last_opened_at })),
    new Set(keepFileIds),
    since,
  );
  // eslint-disable-next-line functional/no-loop-statements -- the batches must run one after another
  for (const ids of chunked(stale)) {
    await db.batch([
      db
        .delete(recipes)
        .where(
          and(eq(recipes.user_id, userId), inArray(recipes.drive_file_id, ids)),
        ),
      db
        .delete(recipeImages)
        .where(
          and(
            eq(recipeImages.user_id, userId),
            inArray(recipeImages.drive_file_id, ids),
          ),
        ),
    ]);
  }
}

/**
 * Forget one recipe everywhere the cache holds it — the recipe row, its
 * embedding, its photo addresses and the user's heart — in a single D1 round trip. The recipe row
 * carries `embedded_at`, so deleting it clears that too.
 */
export async function deleteRecipeData(
  db: Database,
  userId: number,
  driveFileId: string,
): Promise<void> {
  await db.batch([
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
    db
      .delete(embeddings)
      .where(
        and(
          eq(embeddings.user_id, userId),
          eq(embeddings.drive_file_id, driveFileId),
        ),
      ),
    db
      .delete(favourites)
      .where(
        and(
          eq(favourites.user_id, userId),
          eq(favourites.drive_file_id, driveFileId),
        ),
      ),
  ]);
}
