/**
 * @packageDocumentation
 *
 * What differs from one app to the next in the shared HTTP code (`headers.ts`,
 * `csp.ts`, `edge-limits.ts` and `edge-cache.ts`). It covers the pages search
 * engines can index, the pages the edge keeps a copy of (with the query names they
 * can carry and for how long), the files other sites can load, the small files that
 * can be cached for a day, the files the edge limits do not count or count as
 * discovery, and the few outside places and extra rules a page's policy needs.
 * Everything else in those files is the same in every app.
 */

/** The pages search engines can index. Everything else is private. */
export const PUBLIC_PAGES: ReadonlySet<string> = new Set([
  '/',
  '/privacy',
  '/terms',
]);

/**
 * The pages the Worker keeps a copy of at the edge, and answers without waking the
 * app. They are the same as the public pages, because those are the same for every
 * signed-out visitor.
 */
export const EDGE_CACHED_PAGES: ReadonlySet<string> = new Set(PUBLIC_PAGES);

/**
 * The query parameter names a kept page can carry. A request with any other name is
 * never kept, and the copy is keyed by these parameters alone. The set is empty, so
 * the kept pages are only ever asked for without a query string.
 */
export const CACHED_QUERY_PARAMS: ReadonlySet<string> = new Set();

/** How long the edge keeps a page before asking the app again, in seconds. */
export const EDGE_TTL_SECONDS = 300;

/**
 * The files other sites can load as a picture, script or style. Our pages and data
 * are for this site only, which is `same-site`. The few files other sites embed or
 * fetch on purpose, such as the social card, the icons, the manifest and the
 * plain-text files at the root, are open to all and are not marked `noindex`.
 */
export const OPEN_FILES =
  /^\/(opengraph-image\.png|twitter-image\.png|icon\.svg|apple-icon\.png|favicon\.ico|manifest\.webmanifest|robots\.txt|sitemap\.xml|llms\.txt|security-policy\.txt|\.well-known\/.*|icons\/.*|screenshots\/.*)$/u;

/** The small files that rarely change, for which a stale copy is harmless. */
export const RARELY_CHANGING: ReadonlySet<string> = new Set([
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-icon.png',
  '/favicon.ico',
  '/opengraph-image.png',
  '/twitter-image.png',
]);

/**
 * The outside places pages can load pictures from, besides this site (`'self'`) and
 * inline `data:` pictures. The signed-in person's Google photo is the only picture
 * from elsewhere, since recipe photos come through our own address.
 */
export const EXTRA_IMG_SOURCES: readonly string[] = [
  'https://lh3.googleusercontent.com',
];

/** Directives only this app adds to its policy. There are none. */
export const EXTRA_DIRECTIVES: readonly string[] = [];

/**
 * Paths served as static files. Nothing in them needs protecting, and a page loads
 * dozens of them, so they are not counted against the rate limits.
 */
export const STATIC_PREFIXES: readonly string[] = [
  '/_next/',
  '/icons/',
  '/screenshots/',
  '/recipes/',
];

/**
 * The files at the root that crawlers and installers read. The edge counts them as
 * discovery, and they cost nothing to serve.
 */
export const DISCOVERY_PATHS: ReadonlySet<string> = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/health',
]);

/**
 * A cache rule for pages that differ from the default `private, no-cache`, keyed by
 * path. It is empty, because every page here varies by session.
 */
export const PAGE_CACHE_RULES: Readonly<Record<string, string>> = {};
