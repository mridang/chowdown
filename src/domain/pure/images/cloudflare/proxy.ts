/**
 * @packageDocumentation
 *
 * Fetching one picture for the image proxy (see `service.ts` for answering a
 * request): the safe fetch of someone else's file, and the scaling that makes
 * it light. Addresses, widths and the rules for which pictures are ours to
 * proxy are in `address.ts`.
 */

import { fetchCapped } from '@/domain/pure/safe-fetch';
import type { FetchFailure, SafeFetcher } from '@/domain/pure/safe-fetch';

/** The most a picture can weigh before the proxy refuses it: 10 MiB. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

/** How long an original stays at the edge after the fetch, in seconds (7 days). */
const ORIGINAL_KEEP_SECONDS = 7 * 24 * 60 * 60;

/**
 * The part of Cloudflare's Images binding the proxy uses (scale an image, encode
 * it as WebP), so tests can fake it. The binding needs no zone settings, only
 * the `images` entry in `wrangler.jsonc`.
 */
export interface ImagesLike {
  /**
   * Start a transformation of the image in `stream`.
   *
   * @param stream - the bytes of the image
   * @returns the transformation to scale and encode
   */
  input(stream: ReadableStream<Uint8Array>): {
    /**
     * Shrink the image to `width` at most, keeping its proportions. An image is
     * never enlarged.
     */
    transform(options: Readonly<{ width: number; fit: 'scale-down' }>): {
      /** Encode the image in the given format and quality. */
      output(
        options: Readonly<{ format: 'image/webp'; quality: number }>,
      ): Promise<{
        /** The encoded image as a response. */
        response(): Response;
      }>;
    };
  };
}

/**
 * Whether a value works as the Images binding, which means it can take an
 * image as input.
 *
 * @param value - the value to check
 * @returns true when the value has an `input` function
 */
export function isImagesBinding(value: unknown): value is ImagesLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'input' in value &&
    typeof value.input === 'function'
  );
}

/** The HTTP status a failed picture fetch is answered with. */
type ImageFailureStatus = 400 | 404 | 413 | 415 | 502;

/** What fetching a picture gave: its bytes and type, or why not. */
export type ImageResult =
  | {
      /** Always true for a picture that was fetched. */
      readonly ok: true;
      /** The picture, scaled and encoded when scaling worked, otherwise as its site sent it. */
      readonly bytes: ArrayBuffer;
      /** The media type of `bytes`. */
      readonly type: string;
    }
  | {
      /** Always false for a picture that was not fetched. */
      readonly ok: false;
      /** The HTTP status to answer the request with. */
      readonly status: ImageFailureStatus;
      /** A sentence saying why the picture was refused. */
      readonly reason: string;
    };

/** Pictures smaller than this are already light enough to send as they are. */
const SCALE_FROM_BYTES = 24 * 1024;

/** Formats worth scaling. GIF is left out, because scaling would flatten an animated one. */
const SCALABLE = /^image\/(jpeg|jpg|png|webp|avif)$/u;

/** The format scaled pictures are sent in, which every browser that can show a modern page reads. */
const SCALED_TYPE = 'image/webp';

/** How hard the scaled picture is compressed, from 0 to 100. */
const SCALED_QUALITY = 75;

/**
 * Run `work` and give back its result, or undefined when it throws. A failed
 * step is an answer here, not a crash.
 *
 * @param work - the step to run
 * @returns the result of `work`, or undefined if it threw
 */
async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch {
    return undefined;
  }
}

/**
 * Build a refusal to send a picture, with the status to answer with and a
 * sentence saying why.
 *
 * @param status - the HTTP status to answer with
 * @param reason - a sentence saying why the picture is refused
 * @returns the refusal
 */
function refusal(
  status: Extract<ImageResult, { ok: false }>['status'],
  reason: string,
): ImageResult {
  return { ok: false, status, reason };
}

/**
 * The picture scaled down to `width` and encoded as WebP, or undefined when
 * scaling fails or would not make it any smaller. The original is then sent as
 * it is, so a picture is never lost to an optimization. `width` is already one
 * of the app's allowed widths, as the caller snapped it.
 *
 * @param images - the Images binding
 * @param bytes - the original picture
 * @param width - the width to scale to, in pixels
 * @returns the scaled bytes, or undefined to keep the original
 */
async function scaledCopy(
  images: ImagesLike,
  bytes: ArrayBuffer,
  width: number,
): Promise<ArrayBuffer | undefined> {
  const scaled = await attempt(async () => {
    const output = await images
      .input(new Blob([bytes]).stream())
      .transform({ width, fit: 'scale-down' })
      .output({ format: SCALED_TYPE, quality: SCALED_QUALITY });
    return output.response().arrayBuffer();
  });
  return scaled && scaled.byteLength > 0 && scaled.byteLength < bytes.byteLength
    ? scaled
    : undefined;
}

/** How long the picture's site gets to answer and send the picture, in total, in milliseconds. */
const FETCH_TIMEOUT_MS = 8000;

/** What we ask the picture's site for, best format first. */
const ACCEPT_IMAGES = 'image/avif,image/webp,image/apng,image/*;q=0.8';

/**
 * Whether a media type is a raster image: any image except SVG, which can carry
 * script.
 *
 * @param mediaType - the media type, lower case and without parameters
 * @returns true for a raster image
 */
function isRasterImage(mediaType: string): boolean {
  return mediaType.startsWith('image/') && !mediaType.startsWith('image/svg');
}

/**
 * The refusal that answers a fetch that gave no picture.
 *
 * @param failure - why the fetch gave nothing
 * @returns the refusal to send
 */
function refusalFor(failure: FetchFailure): ImageResult {
  switch (failure.reason) {
    case 'blocked': {
      return refusal(400, 'Not a fetchable image address.');
    }
    case 'type': {
      return refusal(415, 'That address is not an image.');
    }
    case 'too-large': {
      return refusal(413, 'The image is too large.');
    }
    case 'status': {
      return failure.status === 404 || failure.status === 410
        ? refusal(404, 'The image is gone.')
        : refusal(502, 'The image site refused.');
    }
    case 'redirects':
    case 'timeout':
    case 'unreachable': {
      return refusal(502, 'The image site did not answer.');
    }
    // no default
  }
}

/**
 * Fetch one picture for the proxy. Only real, reasonably small raster images are
 * accepted: never SVG, which can carry script, and never an HTML page. The fetch
 * is the shared safe one in `safe-fetch.ts`. It reads the picture with a hard
 * byte limit however its site behaves, and it follows a redirect only to another
 * public address. Where the Images binding is available, the picture is scaled
 * down to `width` and sent as WebP, typically a tenth of the original's weight.
 * If scaling fails, the original is passed through, so a picture is never lost
 * to an optimization.
 *
 * @param url - the picture's address on its own site
 * @param width - the width to scale to, in pixels
 * @param deps - the optional fetcher, Images binding and user agent to use. The
 * real `fetch`, no scaling and a neutral user agent are used when left out
 * @returns the picture, or the reason it was refused
 */
export async function fetchImage(
  url: string,
  width: number,
  deps: Readonly<{
    fetcher?: SafeFetcher;
    images?: ImagesLike;
    userAgent?: string;
  }> = {},
): Promise<ImageResult> {
  const fetched = await fetchCapped(url, {
    maxBytes: MAX_IMAGE_BYTES,
    timeoutMs: FETCH_TIMEOUT_MS,
    accept: ACCEPT_IMAGES,
    acceptsType: isRasterImage,
    // Cloudflare-only: keep the original at the edge, ignored elsewhere.
    edgeCache: { cacheEverything: true, cacheTtl: ORIGINAL_KEEP_SECONDS },
    userAgent: deps.userAgent,
    fetcher: deps.fetcher,
  });
  if (!fetched.ok) {
    return refusalFor(fetched);
  }
  const { bytes, type } = fetched;
  const scaled =
    deps.images && SCALABLE.test(type) && bytes.byteLength > SCALE_FROM_BYTES
      ? await scaledCopy(deps.images, bytes, width)
      : undefined;
  return scaled
    ? { ok: true, bytes: scaled, type: SCALED_TYPE }
    : { ok: true, bytes, type };
}
