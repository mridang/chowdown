/**
 * @packageDocumentation
 *
 * Deleting a person's account: everything the app keeps about them goes at once.
 *
 * This is a listed exception to the workflow rules. The erase spans the tables
 * of five modules (recipes, hearts, imports, assistants' grants, sign-in), and
 * a failure part-way must leave the account whole, so it has to be one
 * `db.batch`. A workflow cannot touch tables, so the batch sits behind the
 * {@link AccountEraser} port, declared here and satisfied by `D1AccountEraser`
 * in `./account-eraser` (which the composition root builds). The workflow adds
 * no rule: a later step with real foreign keys can replace the port with one
 * call per module service.
 */

/** Erases every row kept about a person, atomically. */
export interface AccountEraser {
  /** Delete the person's rows from every table in one transaction. */
  erase(userId: number): Promise<void>;
}

/** Deletes the account of a person, with every row that hangs off it. */
export class DeleteAccount {
  /** @param eraser - removes the rows */
  constructor(private readonly eraser: AccountEraser) {}

  /**
   * Delete the account of `userId`, with every row that hangs off it. The
   * person's own Google Drive files are not touched.
   *
   * @param userId - the person to delete
   */
  async run(userId: number): Promise<void> {
    await this.eraser.erase(userId);
  }
}
