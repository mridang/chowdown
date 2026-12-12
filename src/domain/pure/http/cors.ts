/**
 * @packageDocumentation
 *
 * Small HTTP helpers shared by the OAuth and MCP route handlers: CORS, JSON bodies
 * that must not be cached, and reading the bearer token. Browser-based assistants
 * call these endpoints from other origins, so the helpers answer with CORS headers.
 * They hold no state and know nothing about the app, which is why they sit with the
 * other HTTP libraries.
 */

/** An `Authorization: Bearer <token>` header, capturing the token. */
const BEARER_HEADER = /^Bearer\s+(\S+)$/iu;

/**
 * The CORS headers for endpoints a browser-based client can call. The MCP headers
 * are spelled as the spec writes them, because browsers compare header names
 * without regard to case. `Mcp-Session-Id` and `Last-Event-ID` are for clients of
 * the older protocol revisions, which can send them even though this server keeps
 * no sessions or streams. `traceparent`, `tracestate` and `baggage` carry
 * OpenTelemetry trace context. `DELETE` is listed so that a client trying to end a
 * session gets our plain 405 and not a CORS failure. `Retry-After` is exposed so a
 * page can back off when it is rate limited.
 */
// eslint-disable-next-line tslop/no-known-value-widening -- callers index these headers by name, which the literal type does not allow
export const CORS_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': [
    'Authorization',
    'Content-Type',
    'Accept',
    'MCP-Protocol-Version',
    'Mcp-Method',
    'Mcp-Name',
    'Mcp-Session-Id',
    'Last-Event-ID',
    'traceparent',
    'tracestate',
    'baggage',
  ].join(', '),
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Retry-After',
  'Access-Control-Max-Age': '86400',
};

/**
 * The reply to a CORS preflight.
 *
 * @returns an empty 204 carrying the CORS headers
 */
export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * The same answer with the CORS headers added. Better Auth answers the token,
 * revoke and registration endpoints without them, so a browser-based assistant
 * cannot read the reply. Any CORS header the answer already carries is replaced.
 * The status, body and other headers pass through unchanged.
 *
 * @param answer - the answer to open to browsers
 * @returns a new response carrying the CORS headers
 */
export function withCors(answer: Response): Response {
  const cors = new Set(
    Object.keys(CORS_HEADERS).map((name) => name.toLowerCase()),
  );
  const kept = [...answer.headers].filter(([name]) => !cors.has(name));
  return new Response(answer.body, {
    status: answer.status,
    statusText: answer.statusText,
    headers: [...kept, ...Object.entries(CORS_HEADERS)],
  });
}

/**
 * A JSON response that must never be cached or stored. RFC 6749 section 5.1 asks
 * for both `Cache-Control: no-store` and `Pragma: no-cache` on token responses. The
 * `Pragma` header is for HTTP/1.0 caches, so every response carries both.
 *
 * @param body - the JSON body
 * @param status - the status code, 200 by default
 * @param extra - headers added last, so they override the defaults of the same name
 * @returns the response
 */
export function noStoreJson(
  body: unknown,
  status = 200,
  extra: Readonly<Record<string, string>> = {},
): Response {
  return Response.json(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
      ...extra,
    },
  });
}

/**
 * The token from an `Authorization: Bearer ...` header.
 *
 * @param request - the request
 * @returns the token, or undefined when the header is missing or is not a bearer header
 */
export function bearerToken(request: Request): string | undefined {
  const header = request.headers.get('authorization') ?? '';
  const match = BEARER_HEADER.exec(header);
  return match?.[1];
}
