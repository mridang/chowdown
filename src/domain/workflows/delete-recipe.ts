/**
 * @packageDocumentation
 *
 * Deleting a recipe, end to end. The recipe file is moved to the Drive
 * **trash** rather than destroyed, so a mistaken delete can still be undone
 * from Drive. Only then is the cache forgotten: if Drive refuses, nothing local
 * changes and the recipe stays put. A file that is already gone from Drive
 * still has its cache cleaned up, so a half-finished earlier attempt can be
 * completed by retrying.
 */

import type { DriveService } from '@/domain/modules/drive';
import type { RecipeService } from '@/domain/modules/recipes';
import type { SearchService } from '@/domain/modules/search';
import type { User } from '@/domain/modules/identity/users';

/** `'not-found'` means the user has no such recipe; nothing was touched. */
export type DeleteOutcome = 'deleted' | 'not-found';

/** Removes a recipe's cache rows in one round trip. */
export interface RecipeForgetter {
  /** Forget the recipe's row, photo addresses, embedding and heart. */
  run(userId: number, driveFileId: string): Promise<void>;
}

/** Deletes a recipe from Drive and from the cache. */
export class DeleteRecipe {
  /**
   * @param drive - the person's Drive
   * @param recipes - the recipe cache
   * @param forgetter - removes the cache rows atomically
   * @param search - the embedding cache
   */
  constructor(
    private readonly drive: Pick<
      DriveService,
      'accessTokenFor' | 'trashRecipeFile'
    >,
    private readonly recipes: Readonly<{
      recipes: Pick<RecipeService['recipes'], 'findByFileId'>;
    }>,
    private readonly forgetter: RecipeForgetter,
    private readonly search: Pick<SearchService, 'refreshSimilarLists'>,
  ) {}

  /** Delete one recipe of `user`; other recipes stop listing it as similar. */
  async run(user: Readonly<User>, id: string): Promise<DeleteOutcome> {
    const token = await this.drive.accessTokenFor(user);
    const owned = await this.recipes.recipes.findByFileId(user.id, id);
    if (!owned) {
      return 'not-found';
    }
    await this.drive.trashRecipeFile(id, token);
    await this.forgetter.run(user.id, id);
    await this.search.refreshSimilarLists(user.id);
    return 'deleted';
  }
}
