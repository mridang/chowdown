import { services } from '@/domain/services';
/**
 * @packageDocumentation
 *
 * `GET /oauth/authorize`: the path assistants used to start an authorization.
 * It is answered by Better Auth's authorize endpoint under `/api/auth`.
 */

export const dynamic = 'force-dynamic';

export const GET = async (request: Request): Promise<Response> =>
  services().identity.forwardToAuth(request, '/oauth2/authorize');
