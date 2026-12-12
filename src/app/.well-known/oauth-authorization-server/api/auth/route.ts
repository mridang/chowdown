/**
 * @packageDocumentation
 *
 * `/.well-known/oauth-authorization-server/api/auth` (RFC 8414): the metadata
 * for the authorization server whose issuer is `<origin>/api/auth`. Clients
 * build this path from the issuer in the protected resource metadata, so it
 * serves the same document Better Auth serves under `/api/auth`.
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
