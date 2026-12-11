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

import { SESSION_COOKIE } from '@/domain/auth/app';
import { bumpSessionEpoch } from '@/domain/auth/store';
import { endAllSessions } from '@/domain/auth/sessions';
import { requireSignedIn } from '@/domain/session/auth';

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
  const caller = await requireSignedIn(request);
  if (!caller.ok) {
    return caller.response;
  }
  await endAllSessions(caller.user.id);
  await bumpSessionEpoch(caller.user.id);
  const response = new NextResponse(null, { status: 204 });
  response.cookies.delete(SESSION_COOKIE);
  return response;
}
