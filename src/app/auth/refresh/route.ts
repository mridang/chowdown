/**
 * Where pages send someone whose session has ended, or who came back to a page
 * whose header is out of date. Someone signed in goes on to the safe `?returnTo=`
 * path (or `/app`). Someone not signed in goes home, and the old session cookie,
 * if their browser still holds one, is cleared on the way.
 */

import { NextResponse } from 'next/server';
import { services } from '@/domain/services';

import { safeReturnPath } from '@/domain/modules/identity';
import { SESSION_COOKIE } from '@/domain/modules/identity/app';
import { appOrigins } from '@/lib/cloudflare';
import type { NextRequest } from 'next/server';

/**
 * `GET /auth/refresh`: send the person on to the safe `?returnTo=` path (or
 * `/app`), or home with any dead session cookie cleared when they are not signed in.
 *
 * @param request - the request
 * @returns the redirect
 */
export async function GET(request: NextRequest): Promise<Response> {
  const origin = appOrigins.of(request);
  const user = await services().identity.getCurrentUser();
  if (!user) {
    const home = NextResponse.redirect(`${origin}/`);
    home.cookies.delete(SESSION_COOKIE);
    return home;
  }
  const returnTo = safeReturnPath(request.nextUrl.searchParams.get('returnTo'));
  return NextResponse.redirect(`${origin}${returnTo ?? '/app'}`);
}
