/**
 * @packageDocumentation
 *
 * `POST /oauth/token`: the path assistants used to exchange a code or a refresh
 * token. It is answered by Better Auth's token endpoint under `/api/auth`.
 */
import { forwardToAuth } from '@/domain/auth/legacy-paths';
import { preflight, withCors } from '@/domain/modules/oauth';

export const dynamic = 'force-dynamic';

export const POST = async (request: Request): Promise<Response> =>
  withCors(await forwardToAuth(request, '/oauth2/token'));

/** The CORS preflight, answered here so no browser is refused before the POST. */
export const OPTIONS = (): Response => preflight();
