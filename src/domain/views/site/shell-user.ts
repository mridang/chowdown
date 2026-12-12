/**
 * @packageDocumentation
 *
 * What the page header knows about the signed-in person. The server reads it
 * from the session (`src/app/_auth/shell-user.ts`); the header components only
 * show it.
 */

const WHITESPACE_RUN = /\s+/u;

/** What the header shows about the signed-in person. */
export interface ShellUser {
  /** Their first name, for "Hi Mridang". */
  readonly firstName: string;
  /** Their full name, if Google gave one. */
  readonly name: string;
  readonly email: string;
  /** Their Google profile photo, if any. */
  readonly picture?: string;
  /** Whether they have connected Google Drive (a hint; pages check for real). */
  readonly driveConnected: boolean;

  /**
   * The Drive id of their Recipes folder, when the session knows it (not yet
   * checked: the header validates it before using it in a link).
   */
  readonly recipesFolderId?: string;
}

/** The first word of a name, or the part of an email before the "@". */
export function firstNameOf(
  name: string | null | undefined,
  email: string,
): string {
  const first = (name ?? '').trim().split(WHITESPACE_RUN, 1)[0];
  return first || email.split('@', 1)[0] || email;
}
