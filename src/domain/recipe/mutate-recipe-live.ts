/**
 * @packageDocumentation
 *
 * Wires {@link mutateRecipe} to the real Drive and D1 for a signed-in user.
 */

import {
  getFileContent,
  getUserAccessToken,
  updateRecipeFile,
} from '@/domain/facade/drive';
import { RecipeRepository } from '@/domain/modules/recipes';
import { getDatabase } from '@/domain/db/client';
import { mutateRecipe } from '@/domain/recipe/mutate-recipe';
import { indexRecipeWrite } from '@/domain/recipe/tag-index';
import type { Edit, MutateOutcome } from '@/domain/recipe/mutate-recipe';
import type { User } from '@/domain/modules/identity/users';
import type { Database } from '@/domain/db/client';

/**
 * What {@link mutateRecipeForUser} reaches out to, gathered in one place so a
 * test can hand in small fakes. The default is the real database, Drive and
 * tag index.
 */
export interface MutateLiveDeps {
  /** The D1 database. */
  readonly database: () => Database;
  /** A Drive access token for the user. */
  readonly accessToken: (user: Readonly<User>) => Promise<string>;
  /** The cached row for one of the user's recipes, if they have it. */
  readonly findRecipe: (
    db: Database,
    userId: number,
    fileId: string,
  ) => Promise<{ readonly name: string } | undefined>;
  /** Read a file's text from Drive. */
  readonly readFile: (fileId: string, token: string) => Promise<string>;
  /** Overwrite a file's text in Drive. */
  readonly writeFile: (
    fileId: string,
    source: string,
    token: string,
  ) => Promise<void>;
  /** Refresh the cached row (source and tags) after a write. */
  readonly index: (
    db: Database,
    userId: number,
    fileId: string,
    name: string,
    source: string,
  ) => Promise<void>;
}

/** The real thing. */
const liveDeps: MutateLiveDeps = {
  database: getDatabase,
  accessToken: getUserAccessToken,
  findRecipe: async (db, userId, fileId) =>
    new RecipeRepository(db).findByFileId(userId, fileId),
  readFile: getFileContent,
  writeFile: updateRecipeFile,
  index: async (db, userId, fileId, name, source) =>
    indexRecipeWrite(db, userId, fileId, name, source),
};

/** Drive answers a missing file with a 404 inside the error message. */
const isDriveNotFound = (error: unknown) =>
  error instanceof Error && error.message.includes('-> 404');

/**
 * Change a recipe for a user, using their Drive and the D1 cache.
 * @param deps - Collaborators; leave out to use the real ones.
 */
export async function mutateRecipeForUser<T>(
  user: Readonly<User>,
  id: string,
  ifMatch: string | null,
  edit: (current: string) => Edit<T>,
  deps: MutateLiveDeps = liveDeps,
): Promise<MutateOutcome<T>> {
  const db = deps.database();
  const token = await deps.accessToken(user);
  return mutateRecipe(
    {
      owns: async (fileId) =>
        Boolean(await deps.findRecipe(db, user.id, fileId)),
      read: async (fileId): Promise<string | undefined> => {
        try {
          return await deps.readFile(fileId, token);
        } catch (error) {
          if (isDriveNotFound(error)) {
            return undefined;
          }
          throw error;
        }
      },
      write: async (fileId, source) => {
        const row = await deps.findRecipe(db, user.id, fileId);
        await deps.writeFile(fileId, source, token);
        await deps.index(db, user.id, fileId, row?.name ?? fileId, source);
      },
    },
    id,
    ifMatch,
    edit,
  );
}
