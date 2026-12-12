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
import { firstNameOf } from '@/domain/views/site';
import type { ShellUser } from '@/domain/views/site';

/** The signed-in person for the header, or null when signed out. */
export const getShellUser = cache(async (): Promise<ShellUser | null> => {
  const requestHeaders = new Headers(await headers());
  const signed = await services().identity.signedInFrom(requestHeaders);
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
