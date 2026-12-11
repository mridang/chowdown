/**
 * @packageDocumentation
 *
 * Connecting Drive, the one ask besides signing in that a Google round trip can
 * be for. It runs for someone already signed in: it confirms the Google account
 * that approved is the one signed in with, that Drive was actually granted
 * (Google lets people untick it), seals the refresh token and makes sure the
 * app-managed "Recipes" folder exists.
 */

import { services } from '@/domain/services';
import { encryptSecret } from '@/domain/pure/crypto';
import {
  getUserById,
  setRecipesFolderId,
  setRefreshToken,
} from '@/domain/modules/identity/users';
import { ensureRecipesFolder } from '@/domain/facade/drive';
import { getDatabase } from '@/domain/db/client';
import { errorContext } from '@/utils/tracing';
import { logError } from '@/utils/log';
import {
  LANDING_PATH,
  SIGN_IN_FAILED_PATH,
} from '@/domain/modules/identity/app';
import { driveResultPath } from '@/domain/modules/drive/access';
import { checkDriveGrant } from '@/domain/modules/drive/grant';
import { finishFlow } from '@/domain/modules/identity/flow-cookies';
import type {
  GoogleUserResponse,
  TokenResponse,
} from '@/domain/modules/drive/google';
import type { NextResponse } from 'next/server';

/** Where a Drive round trip stands: who is asking, and where it came from. */
export interface DriveContext {
  /** The request the Drive round trip came back with, carrying the session. */
  readonly request: Request;
  readonly env: CloudflareEnv;
  /** This site's public origin. */
  readonly origin: string;
  /** Where to land afterwards, from the cookie set when the trip began. */
  readonly returnTo: string | undefined;
}

/**
 * The Google account id Better Auth kept for the signed-in person, which is
 * their Google subject. A person who signed up through Better Auth has no
 * `users.google_sub`, so this is the one place it is read from.
 *
 * @param requestHeaders - the request's headers, carrying the session
 * @returns the account id, or undefined when there is no session or no Google account
 */
export async function googleSubOf(
  requestHeaders: Headers,
): Promise<string | undefined> {
  const auth = services().identity.auth();
  const answer = await auth.api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
  if (!answer) {
    return undefined;
  }
  const context = await auth.$context;
  const accounts = await context.internalAdapter.findAccounts(answer.user.id);
  return accounts.find((account) => account.providerId === 'google')?.accountId;
}

/**
 * Finish connecting Drive: only for the person who is signed in, and only if
 * the Google account that just approved is theirs.
 *
 * @param context - the round trip
 * @param info - the Google account that approved
 * @param tokens - the tokens Google issued for the Drive grant
 * @returns the redirect that ends the round trip
 */
export async function completeDriveConnect(
  { request, env, origin, returnTo }: DriveContext,
  info: GoogleUserResponse,
  tokens: TokenResponse,
): Promise<NextResponse> {
  const db = getDatabase();
  const signed = await services().identity.signedInFrom(
    new Headers(request.headers),
  );
  const user = signed ? await getUserById(db, signed.user.id) : undefined;
  if (!user) {
    await errorContext.set({ 'auth.failure': 'no_session' });
    return finishFlow(origin, SIGN_IN_FAILED_PATH);
  }
  await errorContext.set({ 'user.id': user.id });
  const grant = checkDriveGrant({
    approvedBy: info.sub,
    signedInAs: (await googleSubOf(new Headers(request.headers))) ?? '',
    tokens,
  });
  if (!grant.ok) {
    await errorContext.set({
      'auth.failure':
        grant.result === 'denied' ? 'drive_not_granted' : 'drive_rejected',
    });
    if (grant.log) {
      logError({ event: 'auth.drive_grant_rejected', detail: grant.log });
    }
    return finishFlow(origin, driveResultPath(grant.result));
  }
  // The fresh access token is used directly (no refresh round trip). The
  // folder comes first so a failure here leaves nothing half-connected.
  const recipesFolderId =
    user.recipes_folder_id ?? (await ensureRecipesFolder(tokens.access_token));
  if (!user.recipes_folder_id) {
    await setRecipesFolderId(db, user.id, recipesFolderId);
  }
  await setRefreshToken(
    db,
    user.id,
    await encryptSecret(grant.refreshToken, env.TOKEN_ENCRYPTION_KEY),
  );
  return finishFlow(origin, returnTo ?? LANDING_PATH);
}
