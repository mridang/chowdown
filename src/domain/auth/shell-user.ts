/**
 * @packageDocumentation
 *
 * Who the page header should greet. It comes from the person's Better Auth
 * session and their row in the users table: one lookup per request, cached for
 * that request.
 */

import { headers } from 'next/headers';
import { cache } from 'react';
import { services } from '@/domain/services';

import { isDriveConnected } from '@/domain/modules/drive/access';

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

/** The signed-in person for the header, or null when signed out. */
export const getShellUser = cache(async (): Promise<ShellUser | null> => {
  const signed = await services().identity.signedInFrom(
    new Headers(await headers()),
  );
  if (!signed) {
    return null;
  }
  const { user } = signed;
  return {
    firstName: firstNameOf(user.name, user.email),
    name: user.name ?? user.email,
    email: user.email,
    picture: user.picture ?? undefined,
    driveConnected: isDriveConnected(user),
    recipesFolderId: user.recipes_folder_id ?? undefined,
  };
});
