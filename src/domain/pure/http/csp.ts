/**
 * @packageDocumentation
 *
 * The Content Security Policy for every response. It is the browser's own list of
 * what a page can load and run, and it stops a script injected through a future
 * bug from running at all. Scripts run only when they carry this response's
 * one-time number, the nonce. Next.js puts the nonce on the scripts and styles it
 * writes once it finds the nonce in the policy on the incoming request, and
 * `strict-dynamic` then lets those scripts load the others they need. Nothing else
 * runs, and nothing is framed, embedded or sent anywhere but this site.
 */

import { base64 } from '@/utils/base64';
import { replacingHeaders } from '@/domain/pure/http/headers';
import { CSP_REPORT_DIRECTIVES } from '@/domain/pure/http/reporting';
import { EXTRA_DIRECTIVES, EXTRA_IMG_SOURCES } from '@/domain/pure/http/site';

const NONCE_OF_PATTERN = /'nonce-([^']+)'/u;

/**
 * A fresh, unguessable nonce: 16 random bytes, base64 encoded.
 *
 * @returns the nonce
 */
// eslint-disable-next-line unicorn/no-keyword-prefix -- newNonce is an exported name of the module's public surface, so it is not renamed
export function newNonce(): string {
  return base64.encode(crypto.getRandomValues(new Uint8Array(16)));
}

/** Which kind of page a policy is for: an ordinary site page, or the sign-in approval screen. */
export type CspSurface = 'site' | 'approval';

/**
 * The policy for one response, carrying that response's nonce.
 *
 * Nobody can frame a page, this site included, because of `frame-ancestors 'none'`.
 * The approval screen (`approval`) is the one exception to the form rule. Its form
 * posts to our own consent endpoint, which answers with a redirect to the client's
 * address: a web page, a localhost port, or an app's own scheme. Browsers check the
 * redirects of a form against `form-action`, so listing `'self'` there would stop
 * them from sending the person back to the app they just approved. The consent
 * endpoint has its own same-origin and CSRF checks, so the directive is left out
 * on that screen rather than set to a value that would mean nothing.
 *
 * @param nonce - the nonce for this response
 * @param surface - the kind of page the policy is for
 * @returns the policy header value
 */
export function buildCsp(nonce: string, surface: CspSurface = 'site'): string {
  const approval = surface === 'approval';
  return [
    "default-src 'none'",
    // Older browsers ignore strict-dynamic and fall back to 'self'.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    ['img-src', "'self'", 'data:', ...EXTRA_IMG_SOURCES].join(' '),
    "font-src 'self'",
    "connect-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'self'",
    ...(approval ? [] : ["form-action 'self'"]),
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
    ...EXTRA_DIRECTIVES,
    ...CSP_REPORT_DIRECTIVES,
  ].join('; ');
}

/**
 * Which policy a path gets. The approval screen at `/oauth/authorize` gets its own
 * policy, because it cannot be framed by anyone and must let the browser follow its
 * redirect back to the assistant. Every other path gets the site policy.
 *
 * @param pathname - the path of the request
 * @returns the surface for that path
 */
export function cspSurfaceFor(pathname: string): CspSurface {
  return pathname === '/oauth/authorize' ? 'approval' : 'site';
}

/**
 * The nonce in a policy, or undefined when the policy carries none.
 *
 * @param csp - the policy header value
 * @returns the nonce, if there is one
 */
export function nonceOf(csp: string): string | undefined {
  return NONCE_OF_PATTERN.exec(csp)?.[1];
}

/**
 * The headers to forward to the app: the caller's own, with the policy and the
 * nonce set to ours. The headers are replaced and not appended, because a policy
 * or nonce header that the caller sent must not survive. Otherwise Next.js can
 * read the caller's nonce instead of ours and render a page, which a cache can
 * then store, whose scripts our policy refuses.
 *
 * @param incoming - the caller's headers
 * @param csp - the policy to send
 * @param nonce - the nonce that goes with the policy
 * @returns a new set of headers
 */
export function forwardedHeaders(
  incoming: Headers,
  csp: string,
  nonce: string,
): Headers {
  return replacingHeaders(incoming, {
    'content-security-policy': csp,
    'x-nonce': nonce,
  });
}
