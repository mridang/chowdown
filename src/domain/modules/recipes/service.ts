/**
 * @packageDocumentation
 *
 * The recipes the app has cached for each person and the imports they have
 * started. The recipe files in Drive are the source of truth; this is the read
 * cache that makes lists instant, plus the drafts an import produces. The
 * service also keeps that cache current: it writes a recipe's row with the tags
 * worked out from its source, and brings the tags of a whole folder up to date.
 */

import { mapSequentially } from '@/domain/pure/async';
import { parseRecipe } from '@/domain/pure/cooklang';
import { extractFacetTags, parseStoredTags } from '@/domain/pure/recipe/tags';
import type { RecipeTags } from '@/domain/pure/recipe/tags';
import type { RecipeFile } from './model';
import type { RecipeFiles } from './ports';
import type { ImportRepository, RecipeRepository } from './repository';
import type { SyncRecipeRow } from './recipes';

/** The cached recipes and the imports of the people who use the app. */
export class RecipeService {
  /**
   * @param recipes - the recipes and photo-address tables
   * @param imports - the recipe imports table
   * @param files - the recipe files in Drive
   */
  constructor(
    readonly recipes: RecipeRepository,
    readonly imports: ImportRepository,
    private readonly files: RecipeFiles,
  ) {}

  /**
   * Write (or refresh) one recipe's row in the cache after a write to Drive.
   * Keeping `source` and `tags` current here is what lets the recipe page and
   * the `/app` grid render straight from D1, with no live Drive round trip.
   * `modifiedTime` is left null by writers that do not know Drive's timestamp,
   * so the next `/app` sync still does one self-healing re-read.
   */
  async cacheWrite(
    userId: number,
    driveFileId: string,
    name: string,
    source: string,
    modifiedTime: string | null = null,
  ): Promise<void> {
    const parsed = parseRecipe(source, name);
    await this.recipes.upsert({
      user_id: userId,
      drive_file_id: driveFileId,
      name,
      title: parsed.title,
      source,
      modified_time: modifiedTime,
      tags: JSON.stringify(extractFacetTags(parsed)),
    });
  }

  /**
   * Ensure every file has a current cached tag set and return a map of Drive
   * file id to tags. Reads (and re-parses) only files that are new, changed, or
   * not yet indexed; everything else is served from the cache.
   *
   * @param cached - the person's cached recipes if the caller has just read
   * them, so the sync does not read them again
   */
  async syncTags(
    userId: number,
    files: readonly RecipeFile[],
    token: string,
    cached?: readonly SyncRecipeRow[],
  ): Promise<ReadonlyMap<string, RecipeTags>> {
    const existing = cached ?? (await this.recipes.listCachedRows(userId));
    const byId = new Map(existing.map((r) => [r.drive_file_id, r]));
    const tagsOf = async (
      file: RecipeFile,
    ): Promise<readonly [string, RecipeTags]> => {
      const known = byId.get(file.id);
      const cachedTags = known ? parseStoredTags(known.tags) : null;
      if (
        known &&
        cachedTags &&
        known.modified_time === (file.modifiedTime ?? null)
      ) {
        return [file.id, cachedTags];
      }
      const source = await this.files.read(file.id, token);
      const parsed = parseRecipe(source, file.name);
      const tags = extractFacetTags(parsed);
      await this.recipes.upsert({
        user_id: userId,
        drive_file_id: file.id,
        name: file.name,
        title: parsed.title,
        source,
        modified_time: file.modifiedTime ?? null,
        tags: JSON.stringify(tags),
        added_at: file.createdTime ?? null,
      });
      return [file.id, tags];
    };
    return new Map(await mapSequentially(files, tagsOf));
  }
}
