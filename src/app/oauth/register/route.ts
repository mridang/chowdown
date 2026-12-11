/**
 * @packageDocumentation
 *
 * `POST /oauth/register`: the path assistants used for dynamic client
 * registration. It is answered by Better Auth's registration endpoint under
 * `/api/auth`. `OPTIONS` is the CORS preflight browser-based assistants send.
 */
import { forwardToAuth } from '@/domain/auth/legacy-paths';
import { preflight, withCors } from '@/domain/modules/oauth';

export const dynamic = 'force-dynamic';

export const POST = async (request: Request): Promise<Response> =>
  withCors(await forwardToAuth(request, '/oauth2/register'));

/** The CORS preflight, answered here so no browser is refused before the POST. */
export const OPTIONS = (): Response => preflight();
