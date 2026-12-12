/**
 * @packageDocumentation
 *
 * Bring the D1 recipe cache in line with the user's Drive folder. Pages render
 * straight from D1 (one fast round trip) and run this *in the background*, so a
 * recipe added or deleted directly in Drive shows up on the next view without
 * anyone waiting on Google or the Drive API.
 */

import type { DriveService } from '@/domain/modules/drive';
import type { RecipeRepository, RecipeService } from '@/domain/modules/recipes';
import type { User } from '@/domain/modules/identity/users';

/** Drops embeddings whose recipe is no longer cached. */
export interface OrphanPruner {
  /** Drop the person's embeddings that have no cached recipe. */
  run(userId: number): Promise<void>;
}

/** Syncs a person's Drive folder into the cache. */
export class SyncDrive {
  /**
   * @param drive - the person's Drive
   * @param recipes - the recipe cache
   * @param pruner - drops embeddings of recipes that are gone
   * @param now - the current time as an ISO string
   */
  constructor(
    private readonly drive: Pick<
      DriveService,
      'accessTokenFor' | 'recipesFolderFor' | 'listRecipeFiles'
    >,
    private readonly recipes: Readonly<{
      recipes: Pick<RecipeRepository, 'listCachedRows' | 'deleteNotIn'>;
      syncTags: RecipeService['syncTags'];
    }>,
    private readonly pruner: OrphanPruner,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  /**
   * Sync one user's Drive folder into D1: list the files, read the cached
   * recipes once, refresh the cached source and tags of anything new or
   * changed, and drop cache rows for files that no longer exist. Returns the
   * Drive file count.
   *
   * Throws `DriveNotConnectedError` if Drive isn't connected or Google no
   * longer accepts the stored login (which is cleared, so the person is offered
   * "reconnect"); other failures are left for the caller to ignore or report.
   */
  async run(user: Readonly<User>): Promise<number> {
    const startedAt = this.now();
    const token = await this.drive.accessTokenFor(user);
    const folderId = await this.drive.recipesFolderFor(user, token);
    const files = await this.drive.listRecipeFiles(folderId, token);
    const cached = await this.recipes.recipes.listCachedRows(user.id);
    await this.recipes.syncTags(user.id, files, token, cached);
    await this.recipes.recipes.deleteNotIn(
      user.id,
      files.map((f) => f.id),
      startedAt,
      cached,
    );
    await this.pruner.run(user.id);
    return files.length;
  }
}
