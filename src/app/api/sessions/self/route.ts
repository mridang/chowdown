/**
 * The caller's own session. Deleting it signs them out; it is idempotent, so
 * signing out twice (or when already signed out) is fine.
 *
 *   DELETE /api/sessions/self → 204.
 */

import { NextResponse } from 'next/server';
import { services } from '@/domain/services';
import { AuthResponses } from '@/app/_auth/responses';

import {
  RequestGuard,
  SESSION_COOKIE,
  SignInFlow,
} from '@/domain/modules/identity';

/**
 * `DELETE /api/sessions/self`: end this browser's Better Auth session and clear
 * its cookies. Answers 204, or 403 when the request came from another site (so
 * a stranger's page cannot sign people out).
 *
 * @param request - the request
 * @returns 204, or the refusal
 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const refused = new RequestGuard().crossSiteRefusal(request);
  if (refused) {
    return new AuthResponses().refusal(refused);
  }
  const response = new NextResponse(null, {
    status: 204,
    headers: await signOutCookies(request),
  });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}

/**
 * The Set-Cookie headers Better Auth answers when it ends the session. A
 * new `Headers` keeps every cookie, so they all reach the browser.
 *
 * @param request - the request
 * @returns the cookie headers, empty when nobody was signed in
 */
async function signOutCookies(request: Request): Promise<Headers> {
  try {
    const answer = await services().identity.auth().api.signOut({
      headers: request.headers,
      asResponse: true,
    });
    return new SignInFlow().cookieHeaders(answer.headers);
  } catch {
    // Nobody was signed in, so there is no session to end.
    return new Headers();
  }
}
