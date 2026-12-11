/**
 * Bring the session cookie up to date with the database (today: whether Google
 * Drive is connected, which the header shows) and send the person back where
 * they were going. Pages can't change cookies, so one that notices the two
 * disagree redirects here. Someone not signed in goes home, and a session
 * cookie that no longer stands for anyone (the session was ended, or the
 * account deleted) is cleared on the way, so pages stop treating them as
 * signed in.
 */

import { NextResponse } from 'next/server';

import {
  getCurrentUser,
  getSession,
  setSessionCookie,
} from '@/domain/session/auth';
import { safeReturnPath } from '@/domain/web-security';
import { SESSION_COOKIE } from '@/domain/auth/app';
import { runtime } from '@/lib/cloudflare';
import { appOrigin } from '@/domain/origin';
import type { NextRequest } from 'next/server';

/**
 * `GET /auth/refresh`: reissue the session cookie from the database and
 * send the person on to the safe `?returnTo=` path (or `/app`). Answers a
 * redirect; someone who is not signed in goes to the home page with any dead
 * session cookie cleared.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const origin = appOrigin(request);
  const user = await getCurrentUser();
  if (!user) {
    const home = NextResponse.redirect(`${origin}/`);
    home.cookies.delete(SESSION_COOKIE);
    return home;
  }
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get('returnTo'));
  const response = NextResponse.redirect(`${origin}${returnTo ?? '/app'}`);
  const session = await getSession();
  await setSessionCookie(response, user, {
    secret: runtime.env().SESSION_SECRET,
    secure: origin.startsWith('https'),
    // Correcting the hint must not lengthen the session: a copied cookie
    // could otherwise be kept alive for ever by calling this route.
    exp: session?.exp,
  });
  return response;
}
