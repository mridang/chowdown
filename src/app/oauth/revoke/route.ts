/**
 * @packageDocumentation
 *
 * `POST /oauth/revoke`: the path assistants used to revoke a token. It is
 * answered by Better Auth's revoke endpoint under `/api/auth`.
 */
import { forwardToAuth } from '@/domain/auth/legacy-paths';
import { preflight, withCors } from '@/domain/modules/oauth';

export const dynamic = 'force-dynamic';

export const POST = async (request: Request): Promise<Response> =>
  withCors(await forwardToAuth(request, '/oauth2/revoke'));

/** The CORS preflight, answered here so no browser is refused before the POST. */
export const OPTIONS = (): Response => preflight();
