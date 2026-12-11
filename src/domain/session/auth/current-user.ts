/**
 * @packageDocumentation
 *
 * Server-side helpers to resolve the signed-in user. Used by Server Components
 * (the pages behind sign-in) and by the API routes. Identity is Better Auth's
 * session for the request, linked to the app's own `users` row by `appUserId`.
 * With no `SESSION_SECRET` nobody can be signed in, so nobody is.
 */

import { headers } from 'next/headers';

import { appAuth } from '@/domain/auth/better-auth';
import { getDatabase } from '@/domain/db/client';
import { getUserById } from '@/domain/db/users';
import { errorContext } from '@/utils/tracing';
import { runtime } from '@/lib/cloudflare';
import type { User } from '@/domain/db/users';
import type { SessionPayload } from '@/domain/session';

/** Who a request's session is for: the app's row and the session's shape. */
export interface SignedIn {
  readonly session: SessionPayload;
  readonly user: User;
}

/**
 * The person a request's Better Auth session belongs to, or null when there is
 * no session, it has expired or was ended, or its person's row is gone. The
 * session is read from the database on every call, so a session ended on
 * another device stops working at once.
 *
 * @param requestHeaders - the headers of the request, carrying the session cookie
 * @returns the person, or null
 */
export async function signedInFrom(
  requestHeaders: Headers,
): Promise<SignedIn | null> {
  if (!runtime.env().SESSION_SECRET) {
    return null;
  }
  const answer = await appAuth().api.getSession({
    headers: requestHeaders,
    query: { disableCookieCache: true },
  });
  if (!answer) {
    return null;
  }
  const linked = answer.user.appUserId;
  if (typeof linked !== 'number') {
    return null;
  }
  const user = await getUserById(getDatabase(), linked);
  if (!user) {
    return null;
  }
  // Only the internal number: an error in this request shows who it was for.
  await errorContext.set({ 'user.id': user.id, 'auth.method': 'session' });
  return {
    session: {
      uid: user.id,
      email: user.email,
      ...(user.name ? { name: user.name } : {}),
      ...(user.picture ? { picture: user.picture } : {}),
      ep: user.session_epoch,
      exp: Math.floor(answer.session.expiresAt.getTime() / 1000),
    },
    user,
  };
}

/**
 * The user for the current request, or null when not signed in or the session
 * was ended (the person signed out everywhere, or the account is gone).
 *
 * @returns the user
 */
export async function getCurrentUser(): Promise<User | null> {
  const signedIn = await signedInFrom(await headers());
  return signedIn?.user ?? null;
}

/**
 * The signed session of the current request, or null when nobody is signed in.
 *
 * @returns the session's claims (who it is for and when it ends)
 */
export async function getSession(): Promise<SessionPayload | null> {
  const signedIn = await signedInFrom(await headers());
  return signedIn?.session ?? null;
}

/**
 * The signed-in user's id, or null. Reads the session and the person's row, so
 * a session the person has since ended is not accepted.
 *
 * @returns the id
 */
export async function getSessionUid(): Promise<number | null> {
  const session = await getSession();
  return session?.uid ?? null;
}

/**
 * The same as {@link getSessionUid}. Kept so callers that must confirm a
 * session is live say so where they read it.
 *
 * @returns the id
 */
export async function getLiveSessionUid(): Promise<number | null> {
  return getSessionUid();
}
