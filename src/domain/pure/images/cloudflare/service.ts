/**
 * @packageDocumentation
 *
 * Answering one request for a picture: from the edge cache when it has the
 * picture, otherwise by fetching it (see `proxy.ts`), keeping a copy at the
 * edge, and sending it on. The cache, the Images binding, the "run this later"
 * hook and the app's access rules (`access.ts`) are passed in, so a test can
 * use small fakes.
 *
 * A picture is fully determined by its address and width, so the browser can
 * keep it for a month without asking again, and the edge keeps its copy for a
 * week. Every answer carries the same headers, from the edge copy or not. A
 * request that cannot be served gets a problem document (RFC 9457), like the
 * rest of the API, that nobody caches.
 */

import { problems } from '@/domain/pure/http/api';
import { isPublicWebUrl } from '@/domain/pure/safe-fetch';
import { SITE_NAME, SITE_URL } from '@/domain/pure/site';
import { DEFAULT_WIDTH } from '@/domain/pure/images/cloudflare/site';
import {
  isAllowedHost,
  snapWidth,
} from '@/domain/pure/images/cloudflare/address';
import { fetchImage } from '@/domain/pure/images/cloudflare/proxy';
import type { SafeFetcher } from '@/domain/pure/safe-fetch';
import type { ImagesLike } from '@/domain/pure/images/cloudflare/proxy';

/** The prefix that marks a weak entity tag, which the comparison ignores. */
const START_W_SLASH = /^W\//u;

/** The two cache operations the service uses. */
export type ImageCache = Pick<Cache, 'match' | 'put'>;

/** Who is allowed to have which picture. The rules differ from app to app. */
export interface ImageAccess {
  /**
   * Asked first, of every request. A refusal is sent as it is, and undefined lets
   * the request go on.
   *
   * @param request - the incoming request
   * @returns the refusal to send, or undefined to go on
   */
  authenticate(request: Request): Promise<Response | undefined>;
  /**
   * Whether `signature` proves this server chose to show the picture at `url`.
   *
   * @param url - the picture's address on its own site
   * @param signature - the signature from the request, or null when there is none
   * @returns true when the signature is valid
   */
  signatureValid(url: string, signature: string | null): Promise<boolean>;

  /**
   * Whether the caller is allowed to have the proxy fetch `url`. Asked only when
   * the edge has no copy, because a stored copy is public and costs nothing to
   * send.
   *
   * @param url - the picture's address on its own site
   * @returns true when the proxy is allowed to fetch the picture
   */
  mayFetch(url: string): Promise<boolean>;
}

/** What the service reaches out to. */
export interface ImageServiceDeps {
  /** The edge cache, where the runtime has one. */
  readonly cache?: ImageCache;
  /** The Images binding, where the deployment has one. */
  readonly images?: ImagesLike;
  /** Fetches the picture from its site. The real `fetch` is used when left out. */
  readonly fetcher?: SafeFetcher;
  /** The app's access rules. */
  readonly access: ImageAccess;
  /** Run work after the response is sent (storing the copy). */
  readonly background: (work: Promise<unknown>) => void;
}

/** How long a browser keeps a picture without asking again, in seconds (30 days). */
export const BROWSER_SECONDS = 30 * 24 * 60 * 60;

/** How long the edge keeps its copy, in seconds (7 days). */
export const EDGE_SECONDS = 7 * 24 * 60 * 60;

/** The longest address the proxy accepts. */
const MAX_URL_LENGTH = 2048;

/**
 * The key a picture is kept under. It leaves out cookies, so everyone shares one
 * copy. That is fine, because the picture is public.
 *
 * @param width - the width the picture is scaled to, in pixels
 * @param url - the picture's address on its own site
 * @returns the cache key, as a request
 */
export function imageCacheKey(width: number, url: string): Request {
  return new Request(
    `https://images.invalid/${width}/${encodeURIComponent(url)}`,
  );
}

/**
 * A refusal, sent as a problem document that no cache keeps.
 *
 * @param status - 400 for a bad address, 403 when the app does not allow the request
 * @param message - a sentence saying why
 * @returns the refusal response
 */
export function refuse(status: 400 | 403, message: string): Response {
  const refusal =
    status === 400 ? problems.badRequest(message) : problems.forbidden(message);
  refusal.headers.set('X-Content-Type-Options', 'nosniff');
  return refusal;
}

/**
 * What a page gets for a picture the other site cannot give us (gone, refusing,
 * not a picture, too large): nothing, with a status that is not an error, so
 * the page shows its own fallback without the browser logging a failed request.
 * Kept for an hour so a dead picture is not asked for again on every page.
 *
 * @returns the empty 204 response
 */
export function unavailable(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** A picture's bytes and what is known about them. */
interface Picture {
  /** The bytes of the picture. */
  readonly bytes: ArrayBuffer;
  /** The media type of the picture. */
  readonly type: string;
  /** The validator of the bytes, quoted. */
  readonly etag: string;
}

/**
 * The headers every picture we send carries. The address and width fully
 * determine the picture, so the browser can keep it for good, and `s-maxage`
 * gives any shared cache in front the same lifetime. The Content-Security-Policy
 * seals the image, so that even if it were opened as a page it would run no
 * script.
 *
 * @param type - the media type of the picture
 * @param etag - the quoted entity tag of the picture
 * @returns the headers to send with the picture
 */
export function imageHeaders(type: string, etag: string): Headers {
  return new Headers({
    'Content-Type': type,
    ETag: etag,
    'Cache-Control': `public, max-age=${BROWSER_SECONDS}, s-maxage=${EDGE_SECONDS}, immutable`,
    'Content-Disposition': 'inline',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-site',
  });
}

/**
 * The first 16 bytes of the SHA-256 of `bytes`, as a quoted entity tag.
 *
 * @param bytes - the bytes to hash
 * @returns the entity tag
 */
async function etagOf(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(digest)]
    .slice(0, 16)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `"${hex}"`;
}

/**
 * Whether an `If-None-Match` header names `etag`, or names everything.
 *
 * @param ifNoneMatch - the header's value, or null when the request has none
 * @param etag - the entity tag of the picture
 * @returns true when the browser's copy is current
 */
function isCurrent(ifNoneMatch: string | null, etag: string): boolean {
  return (
    ifNoneMatch
      ?.split(',')
      .map((tag) => tag.trim().replace(START_W_SLASH, ''))
      .some((tag) => tag === '*' || tag === etag) ?? false
  );
}

/**
 * The answer to a request: the picture (200), or 304 when the browser's copy is
 * current.
 *
 * @param request - the request being answered
 * @param picture - the picture to send
 * @returns the response
 */
function respond(request: Request, picture: Picture): Response {
  const headers = imageHeaders(picture.type, picture.etag);
  return isCurrent(request.headers.get('if-none-match'), picture.etag)
    ? new Response(null, { status: 304, headers })
    : new Response(picture.bytes, { status: 200, headers });
}

/**
 * What the edge keeps: the bytes with their type, validator and the edge's own
 * time to live.
 *
 * @param picture - the picture to store
 * @returns the response to store in the cache
 */
function storedCopy(picture: Picture): Response {
  return new Response(picture.bytes, {
    headers: {
      'Content-Type': picture.type,
      ETag: picture.etag,
      'Cache-Control': `public, max-age=${EDGE_SECONDS}`,
    },
  });
}

/**
 * The picture in a stored copy, or undefined when the copy is not one we made.
 *
 * @param copy - the stored response
 * @returns the picture, or undefined
 */
async function pictureFrom(copy: Response): Promise<Picture | undefined> {
  const type = copy.headers.get('content-type');
  const etag = copy.headers.get('etag');
  return type && etag
    ? { bytes: await copy.arrayBuffer(), type, etag }
    : undefined;
}

/**
 * The response for a request for a picture: `GET /img?url=<address>&w=<width>`,
 * and `&sig=` where the app signs its addresses. The picture is sent with 200,
 * or 304 when the browser's copy is current. An address that is missing, too
 * long or not public gets a 400, as does an address that leads somewhere the
 * proxy refuses. A caller the app does not allow gets a 403. Any other failure
 * belongs to the other site, so it is answered quietly with a 204 (see
 * {@link unavailable}), whether the picture is gone, refused, not an image or too
 * large.
 *
 * @param request - the incoming request
 * @param deps - the cache, Images binding, fetcher, access rules and background hook
 * @returns the response
 */
export async function serveImage(
  request: Request,
  deps: ImageServiceDeps,
): Promise<Response> {
  const { access, cache, fetcher, images } = deps;
  const early = await access.authenticate(request);
  if (early) {
    return early;
  }
  const params = new URL(request.url).searchParams;
  const url = params.get('url') ?? '';
  if (url.length === 0 || url.length > MAX_URL_LENGTH || !isPublicWebUrl(url)) {
    return refuse(400, 'url: must be a public http(s) image address.');
  }
  if (
    !isAllowedHost(url) ||
    !(await access.signatureValid(url, params.get('sig')))
  ) {
    return refuse(403, 'That image is not available through this site.');
  }
  const width = snapWidth(Number(params.get('w')) || DEFAULT_WIDTH);
  const key = imageCacheKey(width, url);
  const hit = await cache?.match(key);
  const kept = hit ? await pictureFrom(hit) : undefined;
  if (kept) {
    return respond(request, kept);
  }
  if (!(await access.mayFetch(url))) {
    return refuse(403, 'That image is not available to you.');
  }
  const result = await fetchImage(url, width, {
    images,
    fetcher,
    userAgent: `${SITE_NAME.toLowerCase()}/1.0 (+${SITE_URL})`,
  });
  if (!result.ok) {
    return result.status === 400
      ? refuse(result.status, result.reason)
      : unavailable();
  }
  const picture: Picture = {
    bytes: result.bytes,
    type: result.type,
    etag: await etagOf(result.bytes),
  };
  if (cache) {
    deps.background(cache.put(key, storedCopy(picture)));
  }
  return respond(request, picture);
}
