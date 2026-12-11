/**
 * @packageDocumentation
 *
 * Better Auth's endpoints: the Google callback, the OAuth server (authorize,
 * token, revoke, keys) and sign-out, all under `/api/auth`. Served by the
 * shared OAuth library through this app's instance; nothing here is part of
 * the REST API in `openapi.json`.
 */

import { appAuth } from '@/domain/auth/better-auth';

export const dynamic = 'force-dynamic';

/**
 * Hand a request to this request's auth instance.
 *
 * @param request - the request
 * @returns the answer
 */
async function handle(request: Request): Promise<Response> {
  return appAuth().handler(request);
}

export const GET = handle;
export const POST = handle;
