/**
 * @packageDocumentation
 *
 * Signing in with Google, through Better Auth: starting it, and carrying the
 * provider's callback to Better Auth's own callback path. What has to be
 * configured before any of it can work is named up front, so sign-in is refused
 * with the missing names rather than half working.
 */

import { NextResponse } from 'next/server';
import { services } from '@/domain/services';

import {
  LANDING_PATH,
  SIGN_IN_FAILED_PATH,
} from '@/domain/modules/identity/app';
import {
  AUTH_BASE_PATH,
  cookieHeaders,
} from '@/domain/modules/identity/better-auth';
import { updateProfile } from '@/domain/modules/identity/users';
import { getDatabase } from '@/domain/db/client';
import { safeReturnPath } from '@/domain/modules/identity';
import { problem } from '@/domain/pure/http/api';
import { appOrigins, runtime } from '@/lib/cloudflare';
import { errorContext } from '@/utils/tracing';
import { logError } from '@/utils/log';

/**
 * The names of the settings signing in needs that are not set, in the order
 * to report them. Empty when sign-in can go ahead. Only names are ever
 * reported, never values.
 *
 * @param env - the Worker's settings
 * @returns the names that are missing
 */
export function missingSignInSettings(
  env: Partial<
    Pick<
      CloudflareEnv,
      'GOOGLE_OAUTH_CLIENT_ID' | 'GOOGLE_OAUTH_CLIENT_SECRET' | 'SESSION_SECRET'
    >
  >,
): string[] {
  const required: ReadonlyArray<readonly [string, string | undefined]> = [
    ['GOOGLE_OAUTH_CLIENT_ID', env.GOOGLE_OAUTH_CLIENT_ID],
    ['GOOGLE_OAUTH_CLIENT_SECRET', env.GOOGLE_OAUTH_CLIENT_SECRET],
    ['SESSION_SECRET', env.SESSION_SECRET],
  ];
  return required.flatMap(([name, value]) => (value ? [] : [name]));
}

/**
 * The request Better Auth should see for Google's callback: the same request,
 * on Better Auth's own callback path for Google.
 *
 * @param request - the request Google sent the browser back with
 * @returns the request to hand to Better Auth
 */
export function callbackRequest(request: Request): Request {
  const { search } = new URL(request.url);
  const url = new URL(
    `${AUTH_BASE_PATH}/callback/google${search}`,
    request.url,
  );
  return new Request(url, request);
}

/**
 * Start a Google sign-in and redirect the browser to Google's consent page.
 * Better Auth keeps the one-time state itself; its cookies ride on the redirect.
 * Refuses with a problem naming what is missing when the server is not set up
 * for signing in.
 *
 * @param request - the request to the sign-in route
 * @returns the redirect
 */
export async function startSignIn(request: Request): Promise<Response> {
  const origin = appOrigins.of(request);
  const missing = missingSignInSettings(runtime.env());
  if (missing.length > 0) {
    await errorContext.set({ 'auth.failure': 'not_configured' });
    logError({ event: 'auth.login.not_configured', missing });
    return problem(
      503,
      '/problems/not-configured',
      'Sign-in is not set up',
      `Sign-in is not set up on this server. Missing: ${missing.join(', ')}.`,
    );
  }
  const params = new URL(request.url).searchParams;
  const answer = await services()
    .identity.auth()
    .api.signInSocial({
      body: {
        provider: 'google',
        callbackURL: safeReturnPath(params.get('returnTo')) ?? LANDING_PATH,
        errorCallbackURL: SIGN_IN_FAILED_PATH,
      },
      headers: request.headers,
      asResponse: true,
    });
  const answered: unknown = await answer.json();
  const url =
    typeof answered === 'object' && answered !== null && 'url' in answered
      ? answered.url
      : undefined;
  if (typeof url !== 'string') {
    return NextResponse.redirect(`${origin}${SIGN_IN_FAILED_PATH}`);
  }
  return NextResponse.redirect(url, {
    headers: cookieHeaders(answer.headers),
  });
}

/**
 * Carry the answer of a finished sign-in back to the browser, and refresh the
 * person's profile from the session it made: Google's current name, email and
 * picture, as a return sign-in always did. A failure there is logged and does
 * not undo the sign-in. Better Auth's own error page (a state it did not issue,
 * say) becomes the app's sign-in failure, with its fixed flag.
 *
 * @param answer - Better Auth's answer to the callback, carrying the session cookie
 * @param origin - this site's public origin
 * @returns the answer to send the browser
 */
export async function finishSignIn(
  answer: Response,
  origin: string,
): Promise<Response> {
  const location = answer.headers.get('location');
  if (
    location !== null &&
    new URL(location, origin).pathname.startsWith(`${AUTH_BASE_PATH}/error`)
  ) {
    await errorContext.set({ 'auth.failure': 'state_mismatch' });
    return NextResponse.redirect(`${origin}${SIGN_IN_FAILED_PATH}`);
  }
  const cookie = answer.headers
    .getSetCookie()
    .map((line) => line.split(';', 1)[0])
    .join('; ');
  if (!cookie) {
    return answer;
  }
  try {
    const session = await services()
      .identity.auth()
      .api.getSession({
        headers: new Headers({ cookie }),
        query: { disableCookieCache: true },
      });
    const linked = session?.user.appUserId;
    if (session && typeof linked === 'number') {
      await updateProfile(getDatabase(), linked, {
        email: session.user.email,
        name: session.user.name,
        picture: session.user.image ?? undefined,
      });
    }
  } catch (error) {
    logError({
      event: 'auth.profile_refresh_failed',
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
  return answer;
}
