/**
 * @packageDocumentation
 *
 * The public surface of the shared HTTP layer. It groups the Worker request
 * pipeline (`serve`), the edge cache and rate limits, the Content Security Policy
 * and its reports, the security and cache headers, the client address, and the
 * per-app page lists these read. Import from this barrel rather than from the
 * individual files, so a file can move without touching its callers.
 */
export type { ServeEnv, ServeApp, ServeDeps } from '@/domain/pure/http/serve';
export { serverTiming, serve } from '@/domain/pure/http/serve';
export { EDGE_LIMITS } from '@/domain/pure/http/extras';
export {
  isEdgeCacheable,
  edgeCacheKey,
  storableCopy,
  withFreshNonce,
  edgeCache,
} from '@/domain/pure/http/edge-cache';
export type {
  RateLimitBinding,
  Counted,
  RefusalStyle,
  ClassSpec,
  GenericClass,
  EdgeLimitEnv,
  EdgeLimits,
} from '@/domain/pure/http/edge-limits';
export {
  GENERIC_CLASSES,
  OVERALL_BINDING,
  genericClass,
  genericLimits,
  counterKey,
  tooManyRequests,
  edgeLimitRefusal,
} from '@/domain/pure/http/edge-limits';
export {
  CSP_REPORT_PATH,
  CSP_REPORT_GROUP,
  REPORTING_ENDPOINTS,
  CSP_REPORT_DIRECTIVES,
} from '@/domain/pure/http/reporting';
export type { CspSurface } from '@/domain/pure/http/csp';
export {
  // eslint-disable-next-line unicorn/no-keyword-prefix -- re-export of the public name from csp.ts
  newNonce,
  buildCsp,
  cspSurfaceFor,
  nonceOf,
  forwardedHeaders,
} from '@/domain/pure/http/csp';
export type { ReportSummary } from '@/domain/pure/http/csp-reports';
export {
  MAX_REPORTS_PER_REQUEST,
  summariseReports,
} from '@/domain/pure/http/csp-reports';
export {
  SECURITY_HEADERS,
  resourcePolicyFor,
  openerPolicyFor,
  replacingHeaders,
  applyResponseHeaders,
} from '@/domain/pure/http/headers';
export {
  UNKNOWN_ADDRESS,
  addressSubject,
  clientSubject,
} from '@/domain/pure/http/client-address';
export {
  PUBLIC_PAGES,
  EDGE_CACHED_PAGES,
  CACHED_QUERY_PARAMS,
  EDGE_TTL_SECONDS,
  OPEN_FILES,
  RARELY_CHANGING,
  EXTRA_IMG_SOURCES,
  EXTRA_DIRECTIVES,
  STATIC_PREFIXES,
  DISCOVERY_PATHS,
  PAGE_CACHE_RULES,
} from '@/domain/pure/http/site';
