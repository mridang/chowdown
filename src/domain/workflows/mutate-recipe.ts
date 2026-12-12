/**
 * @packageDocumentation
 *
 * The one place a recipe's Cooklang file is changed on behalf of the REST API
 * (replace, patch, notes). The steps are always the same: confirm the recipe is
 * the caller's, read the *current* file from Drive (the source of truth, which
 * may have been edited there), check the caller's `If-Match` against it, apply
 * the edit, write it back and refresh the cache.
 */

import { entityTag } from '@/domain/pure/http/api';
import { ifMatchSatisfiedForRecipe } from '@/domain/pure/http/api/recipe-etag';
import type { DriveService } from '@/domain/modules/drive';
import type { RecipeService } from '@/domain/modules/recipes';
import type { User } from '@/domain/modules/identity/users';

/** What an edit function decides. */
export type Edit<T> =
  | { readonly ok: true; readonly source: string; readonly value: T }
  | { readonly ok: false; readonly errors: readonly string[] }
  /** The thing being edited (say, one note) doesn't exist. */
  | { readonly ok: false; readonly missing: true };

/** The outcome of a mutation. */
export type MutateOutcome<T> =
  | {
      readonly kind: 'done';
      readonly source: string;
      readonly etag: string;
      readonly value: T;
    }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'precondition-failed' }
  | { readonly kind: 'invalid'; readonly errors: readonly string[] };

/** Writes a recipe's new text to the cache. */
export interface RecipeWriter {
  /** Refresh the cached row (and embedding) after a write to Drive. */
  run(
    userId: number,
    fileId: string,
    name: string,
    source: string,
  ): Promise<void>;
}

/** Drive answers a missing file with a 404 inside the error message. */
const isDriveNotFound = (error: unknown) =>
  error instanceof Error && error.message.includes('-> 404');

/** The current file text, or undefined when the file is gone from Drive. */
async function readCurrent(
  drive: Pick<DriveService, 'getFileContent'>,
  id: string,
  token: string,
): Promise<string | undefined> {
  try {
    return await drive.getFileContent(id, token);
  } catch (error) {
    if (isDriveNotFound(error)) {
      return undefined;
    }
    throw error;
  }
}

/** Changes a recipe's file in Drive and refreshes its cache row. */
export class MutateRecipe {
  /**
   * @param drive - the person's Drive
   * @param recipes - the recipe cache
   * @param writer - refreshes the cache after a write
   */
  constructor(
    private readonly drive: Pick<
      DriveService,
      'accessTokenFor' | 'getFileContent' | 'updateRecipeFile'
    >,
    private readonly recipes: Readonly<{
      recipes: Pick<RecipeService['recipes'], 'findByFileId'>;
    }>,
    private readonly writer: RecipeWriter,
  ) {}

  /**
   * Change one recipe of `user`. `edit` turns the current source into the new
   * one (or reports why it can't). An edit that changes nothing writes nothing.
   */
  async run<T>(
    user: Readonly<User>,
    id: string,
    ifMatch: string | null,
    edit: (current: string) => Edit<T>,
  ): Promise<MutateOutcome<T>> {
    const token = await this.drive.accessTokenFor(user);
    const row = await this.recipes.recipes.findByFileId(user.id, id);
    if (!row) {
      return { kind: 'not-found' };
    }
    const current = await readCurrent(this.drive, id, token);
    if (current === undefined) {
      return { kind: 'not-found' };
    }
    if (!ifMatchSatisfiedForRecipe(ifMatch, await entityTag(current))) {
      return { kind: 'precondition-failed' };
    }
    const result = edit(current);
    if (!result.ok) {
      return 'missing' in result
        ? { kind: 'not-found' }
        : { kind: 'invalid', errors: result.errors };
    }
    if (result.source !== current) {
      await this.drive.updateRecipeFile(id, result.source, token);
      await this.writer.run(user.id, id, row.name, result.source);
    }
    return {
      kind: 'done',
      source: result.source,
      etag: await entityTag(result.source),
      value: result.value,
    };
  }
}
