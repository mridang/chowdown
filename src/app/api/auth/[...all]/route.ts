/**
 * @packageDocumentation
 *
 * Better Auth's endpoints: the Google callback, the OAuth server (authorize,
 * token, revoke, register, keys) and sign-out, all under `/api/auth`. Served by
 * the shared OAuth library through this app's instance; nothing here is part of
 * the REST API in `openapi.json`. Some requests also start a background clean-up
 * of stale OAuth rows, now and then (see `sweepSometimes`).
 */

import { services } from '@/domain/services';
import { PurgeSchedule } from '@/domain/modules/oauth';
import { runtime } from '@/lib/cloudflare';

export const dynamic = 'force-dynamic';

/**
 * Hand a request to this request's auth instance, then maybe sweep.
 *
 * @param request - the request
 * @returns the answer
 */
async function handle(request: Request): Promise<Response> {
  const answer = await services().identity.auth().handler(request);
  new PurgeSchedule().sweepSometimes(
    services().identity.connections.sweeps(),
    (work) => runtime.runInBackground(work),
  );
  return answer;
}

export const GET = handle;
export const POST = handle;
