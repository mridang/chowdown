/**
 * Google's way back into the app, for signing in and for connecting Drive.
 *
 * Google sends every round trip to this one path. A Drive return (the `state`
 * was made for Drive and matches its one-time cookie) is finished here. Anything
 * else is a sign-in, handed to Better Auth's own Google callback, which signs the
 * person in and sends them on.
 */

import { services } from '@/domain/services';
import { finishDriveReturn, isDriveReturn } from '@/domain/auth/drive-return';
import { callbackRequest, finishSignIn } from '@/domain/auth/sign-in';
import { appOrigins } from '@/lib/cloudflare';
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * `GET /auth/callback`: finish the round trip Google sent the browser back from.
 *
 * @param request - the request Google sent the browser back with
 * @returns the redirect that ends the round trip
 */
export async function GET(request: NextRequest): Promise<Response> {
  if (isDriveReturn(request)) {
    return finishDriveReturn(request);
  }
  const answer = await services()
    .identity.auth()
    .handler(callbackRequest(request));
  return finishSignIn(answer, appOrigins.of(request));
}
