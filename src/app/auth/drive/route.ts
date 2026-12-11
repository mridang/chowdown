/**
 * Start connecting Google Drive, a step of its own after signing in. Asks
 * Google for the one Drive permission chowdown uses (files the app creates)
 * and a refresh token, for the account that is already signed in. Someone not
 * signed in is sent to sign in first and brought straight back here. Someone
 * already connected (say on another device, so this browser's header is out of
 * date) is not sent to Google at all: their session is refreshed and they go on
 * (unless `?force=1`, from a page that has found the stored login unusable).
 */

import { NextResponse } from 'next/server';

import {
  getCurrentUser,
  getSession,
  setSessionCookie,
  startFlowCookies,
} from '@/domain/session/auth';
import { isDriveConnected } from '@/domain/auth/drive-access';
import { buildDriveAuthUrl } from '@/domain/auth/drive-oauth';
// eslint-disable-next-line unicorn/no-keyword-prefix -- the name is exported from its module and used by other modules
import { newState, safeReturnPath } from '@/domain/web-security';
import { runtime } from '@/lib/cloudflare';
import { setErrorContext } from '@/domain/observability/context';
import { appOrigin } from '@/domain/origin';
import type { NextRequest } from 'next/server';

/**
 * `GET /auth/drive`: connect Google Drive for the signed-in person.
 * Answers a redirect: to sign-in first when nobody is signed in, straight on
 * (with a corrected session cookie) when Drive is already connected, or to
 * Google's consent screen otherwise.
 */
export async function GET(request: NextRequest): Promise<Response> {
  await setErrorContext({
    'auth.provider': 'google',
    'auth.flow': 'drive',
    'auth.step': 'start',
  });
  const env = runtime.env();
  const origin = appOrigin(request);
  const secure = origin.startsWith('https');
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get('returnTo'));

  const user = await getCurrentUser();
  if (!user) {
    await setErrorContext({ 'auth.step': 'sign_in_required' });
    const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
    const here = `/auth/drive${query}`;
    return NextResponse.redirect(
      `${origin}/auth/login?returnTo=${encodeURIComponent(here)}`,
    );
  }

  const force = request.nextUrl.searchParams.get('force') === '1';
  if (isDriveConnected(user) && !force) {
    await setErrorContext({ 'auth.step': 'already_connected' });
    const response = NextResponse.redirect(`${origin}${returnTo ?? '/app'}`);
    const session = await getSession();
    await setSessionCookie(response, user, {
      secret: env.SESSION_SECRET,
      secure,
      // Same lifetime as before: this only corrects the hint.
      exp: session?.exp,
    });
    return response;
  }

  await setErrorContext({ 'auth.step': 'consent' });
  const state = newState('drive');
  const response = NextResponse.redirect(
    buildDriveAuthUrl({
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      redirectUri: `${origin}/auth/callback`,
      state,
      loginHint: user.email,
    }),
  );
  startFlowCookies(response, { state, returnTo, secure });
  return response;
}
