/**
 * @packageDocumentation
 *
 * Better Auth's endpoints: the Google callback, the OAuth server (authorize,
 * token, revoke, keys) and sign-out, all under `/api/auth`. Served by the
 * shared OAuth library through this app's instance; nothing here is part of
 * the REST API in `openapi.json`.
 */

import { createAppAuth } from '@/domain/auth/better-auth';
import { getDatabase } from '@/domain/db/client';
import { runtime } from '@/lib/cloudflare';

export const dynamic = 'force-dynamic';

/**
 * Hand a request to this request's auth instance.
 *
 * @param request - the request
 * @returns the answer
 */
async function handle(request: Request): Promise<Response> {
  const env = runtime.env();
  const auth = createAppAuth({
    database: getDatabase(),
    secret: env.SESSION_SECRET,
    google: {
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
    },
  });
  return auth.handler(request);
}

export const GET = handle;
export const POST = handle;
