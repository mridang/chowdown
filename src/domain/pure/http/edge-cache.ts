/**
 * @packageDocumentation
 *
 * The pages anyone can see (the kept pages in `site.ts`) are the same for every
 * signed-out visitor. The Worker keeps a copy of each at the edge and answers from it
 * in a few milliseconds, without waking the app. Anyone with a session cookie skips
 * this and always gets the live, personal page. A deploy changes the cache key,
 * because the version id is part of it, so a new release never serves HTML that
 * points at old, replaced scripts. A copy is not a way around the rate limits:
 * `serve.ts` counts the request first.
 */

import { SITE_NAME } from '@/domain/pure/site';
import { nonceOf } from '@/domain/pure/http/csp';
import { EDGE_LIMITS } from '@/domain/pure/http/extras';
import { replacingHeaders } from '@/domain/pure/http/headers';
import {
  CACHED_QUERY_PARAMS,
  EDGE_CACHED_PAGES,
  EDGE_TTL_SECONDS,
} from '@/domain/pure/http/site';

/** A port at the end of a `Host` header value, such as `:8787`. */
const HOST_PORT_SUFFIX = /:\d+$/u;
/** A caller address in `127.0.0.0/8`, bare or IPv4-mapped. */
const LOOPBACK_IPV4_CALLER = /^(::ffff:)?127\./u;

/** The most query parameters a kept page can carry. */
const MAX_PARAMS = 8;
/** The longest value a parameter of a kept page can have. */
const MAX_VALUE_LENGTH = 64;
/** Addresses a developer reaches the Worker on. What they see is never kept. */
const LOCAL_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
]);

/**
 * Whether the request was made on a developer's own machine: to a local address, or
 * from a loopback address. `wrangler dev` rewrites both the request's URL and its
 * `Host` header to the address in the app's route. It still reports the caller as
 * `::1` or `127.0.0.1` in `cf-connecting-ip`, which Cloudflare sets itself and a
 * visitor cannot choose.
 *
 * @param request - the request
 * @param url - the request's URL
 * @returns true when the request is local
 */
function isLocal(request: Request, url: URL): boolean {
  const host = (request.headers.get('host') ?? '')
    .toLowerCase()
    .replace(HOST_PORT_SUFFIX, '');
  const caller = request.headers.get('cf-connecting-ip') ?? '';
  return (
    LOCAL_HOSTS.has(url.hostname) ||
    LOCAL_HOSTS.has(host) ||
    caller === '::1' ||
    LOOPBACK_IPV4_CALLER.test(caller)
  );
}

/** The kinds of response worth keeping. */
const STORABLE_TYPES: readonly string[] = ['text/html', 'application/rss+xml'];

/**
 * The query of a request, reduced to the parameters a kept page can carry and sorted
 * by name. It is null when the query carries anything else: a name not in `allowed`,
 * a name given twice, a value over {@link MAX_VALUE_LENGTH} characters, or more than
 * {@link MAX_PARAMS} parameters. Refusing those stops a caller from making an
 * unlimited number of copies.
 *
 * @param url - the request's URL
 * @param allowed - the parameter names a kept page can carry
 * @returns the reduced query, or null
 */
function allowedQuery(
  url: URL,
  allowed: ReadonlySet<string>,
): URLSearchParams | null {
  const entries = [...url.searchParams];
  if (entries.length > MAX_PARAMS) {
    return null;
  }
  const names = entries.map(([name]) => name);
  if (
    new Set(names).size !== names.length ||
    entries.some(
      ([name, value]) => !allowed.has(name) || value.length > MAX_VALUE_LENGTH,
    )
  ) {
    return null;
  }
  return new URLSearchParams(
    entries.toSorted(([a], [b]) => Number(a > b) - Number(a < b)),
  );
}

/**
 * Whether this request can be answered from the edge copy, and added to it. It must
 * be a plain GET of one of `pages`, with no query or only parameters in `allowed`,
 * from someone with no session, and not on a developer's own machine.
 *
 * @param request - the request
 * @param pages - the pages the edge keeps, the kept pages unless told otherwise
 * @param sessionCookie - the name of the session cookie, or undefined for an app with no sign-in
 * @param allowed - the query parameter names a kept page can carry
 * @returns true when the request can use the edge copy
 */
export function isEdgeCacheable(
  request: Request,
  pages: ReadonlySet<string> = EDGE_CACHED_PAGES,
  sessionCookie: string | undefined = EDGE_LIMITS.sessionCookie,
  allowed: ReadonlySet<string> = CACHED_QUERY_PARAMS,
): boolean {
  if (request.method !== 'GET') {
    return false;
  }
  const url = new URL(request.url);
  if (!pages.has(url.pathname) || isLocal(request, url)) {
    return false;
  }
  if (allowedQuery(url, allowed) === null) {
    return false;
  }
  if (request.headers.has('authorization')) {
    return false;
  }
  // A session cookie counts even when it is invalid, so the caller gets its own page.
  const cookie = request.headers.get('cookie') ?? '';
  return sessionCookie === undefined || !cookie.includes(`${sessionCookie}=`);
}

/**
 * The cache key for a page at one release: the path and the allowed parameters,
 * sorted by name, so the order a caller wrote them in makes no difference. Use it
 * only for a request that {@link isEdgeCacheable} accepted.
 *
 * @param request - the request
 * @param version - the release id
 * @param allowed - the query parameter names a kept page can carry
 * @returns the cache key, as a request
 */
export function edgeCacheKey(
  request: Request,
  version: string,
  allowed: ReadonlySet<string> = CACHED_QUERY_PARAMS,
): Request {
  const url = new URL(request.url);
  const query = allowedQuery(url, allowed)?.toString() ?? '';
  const search = query ? `?${query}` : '';
  return new Request(
    `https://edge.${SITE_NAME.toLowerCase()}.invalid/${encodeURIComponent(version)}${url.pathname}${search}`,
  );
}

/**
 * A copy of the response fit to keep, or null when it is not. A response is not fit
 * when it is an error, a redirect, something other than a page or a feed, or
 * anything that sets a cookie. The copy is marked public so the edge cache accepts it.
 *
 * @param response - the response from the app
 * @returns the copy, or null
 */
export function storableCopy(response: Response): Response | null {
  if (
    response.status !== 200 ||
    response.headers.has('set-cookie') ||
    !STORABLE_TYPES.some((type) =>
      (response.headers.get('content-type') ?? '').startsWith(type),
    )
  ) {
    return null;
  }
  return new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers: replacingHeaders(response.headers, {
      'Cache-Control': `public, max-age=${EDGE_TTL_SECONDS}`,
    }),
  });
}

/**
 * A cached page with this request's own Content Security Policy nonce in place of
 * the one it was stored with. The copy is shared by every anonymous visitor for
 * several minutes. A nonce that stays the same that long is a password everyone
 * knows, so each hit gets a nonce of its own, swapped into the scripts and into the
 * policy header. A page whose policy carries no nonce is returned as it is.
 *
 * @param cached - the stored response
 * @param nonce - the nonce for this request
 * @param csp - the policy for this request
 * @returns the response with the fresh nonce
 */
export async function withFreshNonce(
  cached: Response,
  nonce: string,
  csp: string,
): Promise<Response> {
  const old = nonceOf(cached.headers.get('content-security-policy') ?? '');
  if (old === undefined) {
    return cached;
  }
  const text = await cached.text();
  return new Response(text.replaceAll(old, nonce), {
    status: cached.status,
    statusText: cached.statusText,
    headers: replacingHeaders(cached.headers, {
      'Content-Security-Policy': csp,
    }),
  });
}

/**
 * Whether a value can be used as the edge cache, which means it answers `match` and
 * `put`.
 *
 * @param value - the value to test
 * @returns true when it is a cache
 */
function isCache(value: unknown): value is Cache {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return (
    'match' in value &&
    typeof value.match === 'function' &&
    'put' in value &&
    typeof value.put === 'function'
  );
}

/**
 * Cloudflare's per-colo cache. It is undefined when running under plain Node.
 *
 * @returns the cache, or undefined
 */
export function edgeCache(): Cache | undefined {
  const store: unknown = 'caches' in globalThis ? globalThis.caches : undefined;
  const cache: unknown =
    typeof store === 'object' && store !== null && 'default' in store
      ? store.default
      : undefined;
  return isCache(cache) ? cache : undefined;
}
