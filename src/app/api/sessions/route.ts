/**
 * All of the caller's sessions at once.
 *
 *   DELETE /api/sessions → 204.
 *
 * "Sign out everywhere": every Better Auth session of the person is deleted, so
 * each browser's cookie stops being accepted, this one's included. The account's
 * session epoch moves on too, which ends any cached view of their recipes.
 */

import { NextResponse } from 'next/server';
import { services } from '@/domain/services';

import { AuthResponses } from '@/app/_auth/responses';
import { SESSION_COOKIE } from '@/domain/modules/identity';

/**
 * `DELETE /api/sessions`: end every session of the signed-in person, on every
 * device, and clear this browser's cookie. Answers 204, 401 when nobody is
 * signed in (or the session had already been ended), or 403 for a request from
 * another site.
 *
 * @param request - the request
 * @returns 204, or the refusal
 */
export async function DELETE(request: Request): Promise<NextResponse> {
  const caller = await services().identity.requireSignedIn(request);
  if (!caller.ok) {
    return new AuthResponses().refusal(caller.refusal);
  }
  await services().identity.users.endAllSessions(caller.user.id);
  await services().identity.users.bumpSessionEpoch(caller.user.id);
  const response = new NextResponse(null, { status: 204 });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
