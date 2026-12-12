/**
 * @packageDocumentation
 *
 * The cross-site check for requests that change state. It reads only headers,
 * so it needs no module and any route can build one where it is used.
 */

import { appOrigins } from '@/lib/cloudflare';
import type { Refusal } from './model';

/**
 * Cross-site request forgery checks and the refusals they describe. The session
 * cookie is `SameSite=Lax`, which already keeps it off cross-site POSTs; this
 * is a second layer that refuses a request made from another site. A refusal
 * is plain data; the route turns it into an RFC 9457 problem response.
 */
export class RequestGuard {
  /**
   * Whether a form post came from our own pages. Browsers say where a request
   * came from in `Sec-Fetch-Site` (reliable, and not affected by referrer
   * policy) and `Origin`. A page served with `Referrer-Policy: no-referrer`,
   * as the approval screen is, sends `Origin: null` on its own same-site form
   * posts, so `null` is not treated as hostile when `Sec-Fetch-Site` says the
   * request is same-origin.
   *
   * @param headers - the request's headers
   * @param origin - the site's own origin
   */
  isSameOriginPost(headers: Headers, origin: string): boolean {
    const fetchSite = headers.get('sec-fetch-site');
    if (fetchSite) {
      return fetchSite === 'same-origin';
    }
    const sentFrom = headers.get('origin');
    return !sentFrom || sentFrom === origin;
  }

  /**
   * The refusal for a request made from another site, or undefined when it
   * came from our own pages. Signing someone out from another site is a
   * nuisance attack, so it is checked before anything about who is signed in
   * is revealed.
   *
   * @param request - the request being served
   */
  crossSiteRefusal(request: Request): Refusal | undefined {
    return this.isSameOriginPost(request.headers, appOrigins.of(request))
      ? undefined
      : {
          status: 403,
          type: '/problems/forbidden',
          title: 'Forbidden',
          detail: 'Cross-site requests are not allowed.',
        };
  }
}
