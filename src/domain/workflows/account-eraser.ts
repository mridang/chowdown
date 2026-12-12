/**
 * @packageDocumentation
 *
 * Erasing a person from the database. Used by account deletion: everything
 * chowdown keeps about someone is keyed by their user id, and all of it goes
 * together, in one transaction, so a failure part-way leaves the account whole
 * rather than half erased. The person's own Google Drive files are not touched
 * (they belong to the person, and deleting the account is not a request to
 * delete their recipes).
 *
 * This is a listed exception to "a module reads and writes only its own
 * tables": the delete spans the tables of several modules and must stay one
 * `db.batch` to be atomic, so it lives here, next to the combined schema, and
 * the `deleteAccount` workflow reaches it through its `AccountEraser` port.
 */

import { eq, inArray } from 'drizzle-orm';

import {
  embeddings,
  favourites,
  oauthCodes,
  oauthGrants,
  oauthTokens,
  recipeImages,
  recipeImports,
  recipes,
  user,
  users,
} from '@/domain/db/schema';
import type { Database } from '@/domain/db/client';

import type { AccountEraser } from '@/domain/workflows/delete-account';

/** Deletes a person's rows from every table, in one transaction. */
export class D1AccountEraser implements AccountEraser {
  /** @param db - the database */
  constructor(private readonly db: Database) {}

  /**
   * Delete the user row and every row that hangs off it: cached recipes and
   * their embeddings (`embedded_at` goes with the recipe rows), hearts, import
   * drafts, the connections they gave to assistants (grants, with the tokens
   * and unspent codes behind them), and the sign-in identity Better Auth keeps
   * for the person (its sessions and Google account go with it). The recipes go
   * before the user because they reference it.
   */
  async erase(userId: number): Promise<void> {
    const { db } = this;
    await db.batch([
      db
        .delete(oauthTokens)
        .where(
          inArray(
            oauthTokens.grant_id,
            db
              .select({ id: oauthGrants.id })
              .from(oauthGrants)
              .where(eq(oauthGrants.user_id, userId)),
          ),
        ),
      db.delete(oauthCodes).where(eq(oauthCodes.user_id, userId)),
      db.delete(oauthGrants).where(eq(oauthGrants.user_id, userId)),
      db.delete(recipeImports).where(eq(recipeImports.user_id, userId)),
      db.delete(favourites).where(eq(favourites.user_id, userId)),
      db.delete(embeddings).where(eq(embeddings.user_id, userId)),
      db.delete(recipeImages).where(eq(recipeImages.user_id, userId)),
      db.delete(recipes).where(eq(recipes.user_id, userId)),
      db.delete(user).where(eq(user.appUserId, userId)),
      db.delete(users).where(eq(users.id, userId)),
    ]);
  }
}
