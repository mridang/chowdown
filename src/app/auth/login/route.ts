/**
 * Start the Google sign-in flow. Better Auth keeps the one-time state, and the
 * browser is redirected to Google's consent screen. Refuses, naming what is
 * missing, when the server is not set up for signing in (see `sign-in.ts`).
 */

import { startSignIn } from '@/domain/auth/sign-in';
import type { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * `GET /auth/login`: send the browser to Google to sign in.
 *
 * @param request - the request, optionally naming where to land (`returnTo`)
 * @returns the redirect
 */
export async function GET(request: NextRequest): Promise<Response> {
  return startSignIn(request);
}
