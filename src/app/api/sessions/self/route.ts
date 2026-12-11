/**
 * The caller's own session. Deleting it signs them out; it is idempotent, so
 * signing out twice (or when already signed out) is fine.
 *
 *   DELETE /api/sessions/self → 204.
 */

import { NextResponse } from 'next/server';

import { SESSION_COOKIE } from '@/domain/auth/app';
import { appAuth } from '@/domain/auth/better-auth';
import { crossSiteRefusal } from '@/domain/session/auth';

/**
 * `DELETE /api/sessions/self`: end this browser's Better Auth session and clear
 * its cookies. Answers 204, or 403 when the request came from another site (so
 * a stranger's page cannot sign people out).
 *
 * @param request - the request
 * @returns 204, or the refusal
 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const refused = crossSiteRefusal(request);
  if (refused) {
    return refused;
  }
  const response = new NextResponse(null, { status: 204 });
  try {
    const answer = await appAuth().api.signOut({
      headers: request.headers,
      asResponse: true,
    });
    for (const cookie of answer.headers.getSetCookie()) {
      response.headers.append('set-cookie', cookie);
    }
  } catch {
    // Nobody was signed in, so there is no session to end.
  }
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
