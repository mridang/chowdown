/**
 * @packageDocumentation
 *
 * How the Worker answers a request. The logic lives here and not in `src/worker.ts`,
 * because that file cannot be type-checked: the app it forwards to is generated at
 * build time. Keeping the logic here lets it be checked and tested. A request goes
 * through four steps:
 *
 *  1. a caller over a rate limit is refused at once (`edge-limits.ts`), before
 *     anything is looked up, so a page that is cached still counts.
 *  2. a kept page can come from the edge copy (`edge-cache.ts`), with a fresh
 *     Content Security Policy nonce of its own.
 *  3. everything else goes to the app, with the policy and its nonce on the
 *     request (that is where Next.js looks for it) and on the response.
 *  4. whatever goes back carries the site's security and cache headers, and a
 *     `Server-Timing` header with how long the Worker took and where.
 *
 * This file is the same in every app. What an app counts against its rate limits
 * is in its own `extras.ts`, which has the same exports everywhere.
 */

import { errorContext } from '@/utils/tracing';
import {
  buildCsp,
  cspSurfaceFor,
  forwardedHeaders,
  createNonce,
} from '@/domain/pure/http/csp';
import {
  edgeCache,
  edgeCacheKey,
  isEdgeCacheable,
  storableCopy,
  withFreshNonce,
} from '@/domain/pure/http/edge-cache';
import { edgeLimitRefusal } from '@/domain/pure/http/edge-limits';
import { EDGE_LIMITS } from '@/domain/pure/http/extras';
import {
  applyResponseHeaders,
  replacingHeaders,
} from '@/domain/pure/http/headers';
import {
  CACHED_QUERY_PARAMS,
  EDGE_CACHED_PAGES,
} from '@/domain/pure/http/site';
import type { EdgeLimitEnv, EdgeLimits } from '@/domain/pure/http/edge-limits';

/** What the Worker is given besides the request: the rate-limit bindings and the release metadata. */
export type ServeEnv = EdgeLimitEnv & {
  readonly CF_VERSION_METADATA?: { readonly id?: string };
};

/** The part of the execution context the edge code uses: work handed to `waitUntil`. */
export type ServeContext = Pick<ExecutionContext, 'waitUntil'>;

/** The part of the edge cache the edge code uses: the two members it reads and writes. */
export type ServeCache = Pick<Cache, 'match' | 'put'>;

/** The app that answers what the edge does not: the generated OpenNext handler. */
export interface ServeApp {
  /**
   * Answer one request that the edge has passed on.
   *
   * @param request - the request, with its flow id and policy already set
   * @param env - the Worker's bindings
   * @param ctx - the execution context
   * @returns the response, or a promise of it
   */
  fetch(
    request: Request,
    env: ServeEnv,
    ctx: ServeContext,
  ): Response | Promise<Response>;
}

/** The pieces `serve` works with, passed in so a test can supply its own. */
export interface ServeDeps {
  readonly app: ServeApp;
  /** The edge cache, or undefined where there is none (plain Node). */
  readonly cache?: ServeCache;
  /** What is rate limited, and how. The app's own is used unless a test supplies another. */
  readonly limits?: EdgeLimits;
  /** The pages the edge can keep a copy of. The app's own are used unless a test supplies others. */
  readonly pages?: ReadonlySet<string>;
  /** The query parameters a kept page can carry. The app's own are used unless a test supplies others. */
  readonly queryParams?: ReadonlySet<string>;
}

/**
 * A copy of the response with one more header set. Responses from the app are
 * read-only, so the copy is built from the old one.
 *
 * @param response - the response to copy
 * @param name - the header name
 * @param value - the header value
 * @returns the copy
 */
function withHeader(response: Response, name: string, value: string): Response {
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: replacingHeaders(response.headers, { [name]: value }),
  });
}

/** What happened to a request, for the `Server-Timing` header. */
interface Timing {
  /** What the edge cache did: kept page served, looked and missed, or not consulted. */
  readonly edge: 'hit' | 'miss' | 'skip';
  /** Milliseconds the app took, when it was asked. */
  readonly appMs?: number;
}

/** The answer to a request, and what happened on the way to it. */
interface Answered {
  readonly response: Response;
  readonly timing: Timing;
}

/**
 * Milliseconds as `Server-Timing` wants them: a number with at most one decimal
 * place. Negative values become zero.
 *
 * @param value - the milliseconds
 * @returns the rounded value as text
 */
function ms(value: number): string {
  return String(Math.round(Math.max(value, 0) * 10) / 10);
}

/**
 * The `Server-Timing` value: the total time, the edge cache outcome and, when the
 * app was asked, how long the app took.
 *
 * @param totalMs - the total time the Worker took
 * @param timing - what happened to the request
 * @returns the header value
 */
export function serverTiming(totalMs: number, timing: Timing): string {
  return [
    `total;dur=${ms(totalMs)}`,
    `edge;desc="${timing.edge}"`,
    ...(timing.appMs === undefined ? [] : [`app;dur=${ms(timing.appMs)}`]),
  ].join(', ');
}

/** The longest `X-Flow-ID` a caller can send, and the characters it can contain. */
const FLOW_ID = /^[A-Za-z0-9._:~-]{1,128}$/u;

/**
 * Answer one request. Every answer carries an `X-Flow-ID`: the caller's own when it
 * sent a valid one, otherwise a fresh one. The app sees the same id on the request,
 * so a request can be followed through the logs.
 *
 * @param request - the request
 * @param env - the Worker's bindings
 * @param ctx - the execution context
 * @param deps - the app and the pieces it works with
 * @returns the response
 */
export async function serve(
  request: Request,
  env: ServeEnv,
  ctx: ServeContext,
  deps: ServeDeps,
): Promise<Response> {
  const sent = request.headers.get('X-Flow-ID');
  const flowId =
    sent !== null && FLOW_ID.test(sent) ? sent : crypto.randomUUID();
  await errorContext.set({ 'flow.id': flowId });
  const tagged = new Request(request, {
    headers: replacingHeaders(request.headers, { 'X-Flow-ID': flowId }),
  });
  const started = performance.now();
  const { response, timing } = await answer(tagged, env, ctx, deps);
  if (response.status === 101 || response.webSocket) {
    return response;
  }
  // The Workers clock only moves on I/O, so small values are normal.
  const own = serverTiming(performance.now() - started, timing);
  const sentTiming = response.headers.get('Server-Timing');
  return withHeader(
    withHeader(response, 'X-Flow-ID', flowId),
    'Server-Timing',
    sentTiming ? `${sentTiming}, ${own}` : own,
  );
}

/**
 * Answer one request after it has been given its flow id. A caller over a rate
 * limit is refused first. Then a kept page is served from the edge when a copy is
 * stored. Otherwise the app answers, and its page is kept when it can be.
 *
 * @param request - the request, with its flow id
 * @param env - the Worker's bindings
 * @param ctx - the execution context
 * @param deps - the app and the pieces it works with
 * @returns the answer and what happened on the way
 */
async function answer(
  request: Request,
  env: ServeEnv,
  ctx: ServeContext,
  {
    app,
    cache = edgeCache(),
    limits = EDGE_LIMITS,
    pages = EDGE_CACHED_PAGES,
    queryParams = CACHED_QUERY_PARAMS,
  }: ServeDeps,
): Promise<Answered> {
  const refused = await edgeLimitRefusal(request, env, limits);
  if (refused) {
    return {
      response: applyResponseHeaders(request, refused),
      timing: { edge: 'skip' },
    };
  }
  const nonce = createNonce();
  const csp = buildCsp(nonce, cspSurfaceFor(new URL(request.url).pathname));
  const key =
    cache !== undefined &&
    isEdgeCacheable(request, pages, limits.sessionCookie, queryParams)
      ? edgeCacheKey(request, env.CF_VERSION_METADATA?.id ?? 'dev', queryParams)
      : undefined;
  if (cache && key) {
    const hit = await cache.match(key);
    if (hit) {
      return {
        response: applyResponseHeaders(
          request,
          await withFreshNonce(hit, nonce, csp),
        ),
        timing: { edge: 'hit' },
      };
    }
  }
  const forwarded = new Request(request, {
    headers: forwardedHeaders(request.headers, csp, nonce),
  });
  const appStarted = performance.now();
  const fetched = await app.fetch(forwarded, env, ctx);
  const appMs = performance.now() - appStarted;
  const isHtml = (fetched.headers.get('content-type') ?? '').startsWith(
    'text/html',
  );
  const response =
    isHtml && !fetched.headers.has('content-security-policy')
      ? withHeader(fetched, 'Content-Security-Policy', csp)
      : fetched;
  if (cache && key) {
    const copy = storableCopy(response);
    if (copy) {
      ctx.waitUntil(cache.put(key, copy));
    }
  }
  return {
    response: applyResponseHeaders(request, response),
    timing: { edge: cache && key ? 'miss' : 'skip', appMs },
  };
}
