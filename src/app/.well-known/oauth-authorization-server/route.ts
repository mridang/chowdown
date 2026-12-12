/**
 * @packageDocumentation
 *
 * `/.well-known/oauth-authorization-server` (RFC 8414), the address clients
 * used before Better Auth. The document is the one Better Auth serves, so the
 * endpoints it lists answer.
 */
import { services } from '@/domain/services';
import { preflight, withCors } from '@/domain/pure/http/cors';

export const dynamic = 'force-dynamic';

/** `GET`: Better Auth's authorization server metadata. */
export const GET = async (request: Request): Promise<Response> =>
  withCors(
    await services().identity.forwardToAuth(
      request,
      '/.well-known/oauth-authorization-server',
    ),
  );

/** The CORS preflight, answered here so no browser is refused before the GET. */
export const OPTIONS = (): Response => preflight();
