/**
 * @packageDocumentation
 *
 * The response headers every page and API answer carries: browser security settings
 * and caching rules. They are applied in one place, the Worker entry
 * (`src/worker.ts`), so a new route cannot forget them. Static files bypass the
 * Worker, so `public/_headers` repeats the same security headers for them, and a
 * test keeps the two in step.
 */

import { REPORTING_ENDPOINTS } from '@/domain/pure/http/reporting';
import {
  OPEN_FILES,
  PAGE_CACHE_RULES,
  PUBLIC_PAGES,
  RARELY_CHANGING,
} from '@/domain/pure/http/site';

/**
 * The security headers for every response.
 *
 * `X-Content-Type-Options` stops a browser from guessing a different content type.
 * `Referrer-Policy` sends other sites only our origin, and nothing at all on a
 * downgrade. `Strict-Transport-Security` asks for HTTPS only, for two years, on this
 * host and its subdomains. `Permissions-Policy` switches off every powerful feature
 * in OWASP's list, because nothing here needs them. The one exception is
 * `clipboard-write`, which is limited to this origin and not switched off, since the
 * copy buttons write to the clipboard and third parties still cannot.
 * `X-DNS-Prefetch-Control` stops the early resolution of the hosts of links.
 * `X-Permitted-Cross-Domain-Policies` keeps Flash and PDF plugins from loading policy
 * files from this host. `Content-Security-Policy` stops anyone framing this site, and
 * keeps forms, `<base>` and plugins on a short leash. `X-Frame-Options` is set to
 * `DENY` for browsers that do not read the policy's frame rule. `Origin-Agent-Cluster`
 * gives this origin its own agent cluster, so it shares no memory or event loop with
 * other origins on the same site. `Cross-Origin-Opener-Policy` keeps other windows
 * from reaching into this one.
 */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Permissions-Policy':
    'accelerometer=(), autoplay=(), camera=(), clipboard-read=(), clipboard-write=(self), cross-origin-isolated=(), display-capture=(), encrypted-media=(), fullscreen=(), gamepad=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), interest-cohort=(), keyboard-map=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(), publickey-credentials-get=(), screen-wake-lock=(), serial=(), sync-xhr=(), unload=(), usb=(), web-share=(), xr-spatial-tracking=()',
  'X-DNS-Prefetch-Control': 'off',
  'X-Permitted-Cross-Domain-Policies': 'none',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'X-Frame-Options': 'DENY',
  'Origin-Agent-Cluster': '?1',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/**
 * The `Cross-Origin-Resource-Policy` for a path: `cross-origin` for the few open
 * files, and `same-site` for everything else.
 *
 * @param pathname - the path of the response
 * @returns the policy value
 */
export function resourcePolicyFor(pathname: string): string {
  return OPEN_FILES.test(pathname) ? 'cross-origin' : 'same-site';
}

/**
 * The `Cross-Origin-Opener-Policy` for a path. Everywhere except one place, it cuts
 * other windows off from this one. The approval screen is the exception. An
 * assistant that opens it in a popup finishes sign-in through the window that opened
 * it, and `same-origin` would sever that link as soon as the popup lands here. The
 * screen holds nothing that a window which opened it can read.
 *
 * @param pathname - the path of the response
 * @returns the policy value
 */
export function openerPolicyFor(pathname: string): string {
  return pathname === '/oauth/authorize'
    ? 'unsafe-none'
    : SECURITY_HEADERS['Cross-Origin-Opener-Policy'];
}

/** One response header: its name and value. */
type HeaderPair = [string, string];

/**
 * A copy of `headers` with each of `replacements` set, replacing any header with the
 * same name. The original is left as it was, though a `Response` from the app is
 * read-only anyway.
 *
 * @param headers - the headers to copy
 * @param replacements - the headers to set, by name
 * @returns the new headers
 */
export function replacingHeaders(
  headers: Headers,
  replacements: Readonly<Record<string, string>>,
): Headers {
  const names = new Set(Object.keys(replacements).map((n) => n.toLowerCase()));
  const kept: HeaderPair[] = [...headers].filter(([name]) => !names.has(name));
  return new Headers([...kept, ...Object.entries(replacements)]);
}

/** Tells crawlers not to index a page or follow its links. */
const NOINDEX: HeaderPair = ['X-Robots-Tag', 'noindex, nofollow'];

/**
 * The `Cache-Control` value for a path, or null to keep the response's own. An app's
 * rule for the path wins. Otherwise, rarely changing files get a day in shared caches,
 * and our own HTML pages get `private, no-cache`, because they are personal.
 *
 * @param pathname - the path of the response
 * @param response - the response
 * @param rules - the cache rules for paths, by path
 * @returns the value, or null
 */
function cacheControlFor(
  pathname: string,
  response: Response,
  rules: Readonly<Record<string, string>>,
): string | null {
  const own = Object.hasOwn(rules, pathname) ? rules[pathname] : undefined;
  if (own !== undefined) {
    return own;
  }
  if (RARELY_CHANGING.has(pathname)) {
    return 'public, max-age=86400, stale-while-revalidate=604800';
  }
  const type = response.headers.get('content-type') ?? '';
  const isPage = type.startsWith('text/html');
  const ours = !pathname.startsWith('/api/') && !pathname.startsWith('/oauth/');
  if (isPage && ours) {
    // Not "no-store": that would stop the back button restoring a page instantly.
    return 'private, no-cache';
  }
  return null;
}

/**
 * The response with the site's security headers added and, where it has one, a better
 * cache rule. Anything outside the public pages and the open files is marked
 * `noindex, nofollow` for crawlers. A response that sets its own security headers,
 * such as the sign-in approval page, keeps them.
 *
 * @param request - the request the response answers
 * @param response - the response from the app
 * @param pageCacheRules - the cache rules by path, the app's own unless a test supplies others
 * @returns a new response with the headers applied
 */
export function applyResponseHeaders(
  request: Request,
  response: Response,
  pageCacheRules: Readonly<Record<string, string>> = PAGE_CACHE_RULES,
): Response {
  // Rebuilding an upgrade response would break the connection, so it passes through.
  if (response.status === 101 || response.webSocket) {
    return response;
  }
  const { pathname } = new URL(request.url);
  const present = response.headers;
  const leftAlone = PUBLIC_PAGES.has(pathname) || OPEN_FILES.test(pathname);
  const candidates: HeaderPair[] = [
    ...Object.entries(SECURITY_HEADERS).map(([name, value]): HeaderPair => [
      name,
      name === 'Cross-Origin-Opener-Policy' ? openerPolicyFor(pathname) : value,
    ]),
    ['Cross-Origin-Resource-Policy', resourcePolicyFor(pathname)],
    ['Reporting-Endpoints', REPORTING_ENDPOINTS],
    ...(leftAlone ? [] : [NOINDEX]),
  ];
  const defaults = candidates.filter(([name]) => !present.has(name));
  const cache = cacheControlFor(pathname, response, pageCacheRules);
  const replacing: HeaderPair[] = cache ? [['Cache-Control', cache]] : [];
  const kept: HeaderPair[] = [...present].filter(
    ([name]) => replacing.length === 0 || name !== 'cache-control',
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers([...kept, ...defaults, ...replacing]),
  });
}
