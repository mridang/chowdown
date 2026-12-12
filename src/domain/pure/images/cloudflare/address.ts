/**
 * @packageDocumentation
 *
 * Our own addresses for pictures that live on other websites. Loading them
 * straight from there is slow (a new connection per site and full-size files),
 * leaks which pages you open to every site through referrers and cookies,
 * breaks when a site blocks hotlinking, and forces the Content Security Policy
 * to name every picture host. So pages ask our own `/img` for each picture
 * instead (see `service.ts`), which fetches it once, scales it down and keeps a
 * copy at the edge.
 *
 * This module is the part pages use, so it holds no server code. It builds
 * those addresses and decides which pictures are ours to proxy. The hosts and
 * widths an app uses are in `site.ts`.
 */

import { isPublicWebUrl } from '@/domain/pure/safe-fetch';
import { parseUrl } from '@/utils/url';
import {
  ALLOWED_HOSTS,
  ALLOWED_WIDTHS,
} from '@/domain/pure/images/cloudflare/site';

/** The path every app serves its pictures from. */
export const IMAGE_PATH = '/img';

/** The widest picture an app offers, in pixels. */
const LARGEST_WIDTH = Math.max(...ALLOWED_WIDTHS);

/**
 * The nearest allowed width at or above `width`, or the largest allowed width
 * when none is.
 *
 * @param width - the width wanted, in pixels
 * @returns the allowed width to use
 */
export function snapWidth(width: number): number {
  return (
    ALLOWED_WIDTHS.toSorted((a, b) => a - b).find(
      (allowed) => allowed >= width,
    ) ?? LARGEST_WIDTH
  );
}

/**
 * Our address for the picture at `url`, scaled to the nearest allowed width.
 *
 * @param url - the picture's address on the site that hosts it
 * @param width - the width wanted, in pixels
 * @param signature - the proof that this server chose to show the picture, when
 * the app signs its addresses (see `access.ts`)
 * @returns the path and query that serve the picture
 */
export function imageSrc(
  url: string,
  width: number,
  signature?: string,
): string {
  const proof = signature ? `&sig=${encodeURIComponent(signature)}` : '';
  return `${IMAGE_PATH}?url=${encodeURIComponent(url)}&w=${snapWidth(width)}${proof}`;
}

/**
 * A `srcset` of our addresses for a picture, one entry per width.
 *
 * @param url - the picture's address on the site that hosts it
 * @param widths - the widths to offer, in pixels. Every allowed width by default.
 * @param signature - the proof that this server chose to show the picture
 * @returns the value of a `srcset` attribute
 */
export function imageSrcSet(
  url: string,
  widths: readonly number[] = ALLOWED_WIDTHS,
  signature?: string,
): string {
  return widths
    .map((w) => `${imageSrc(url, w, signature)} ${snapWidth(w)}w`)
    .join(', ');
}

/**
 * Whether the host of an address is one this app serves pictures from. Every
 * public host qualifies when the app names none.
 *
 * @param value - the address to check
 * @returns true when the app serves pictures from the address's host
 */
export function isAllowedHost(value: string): boolean {
  const host = parseUrl(value)?.hostname.toLowerCase();
  return (
    host !== undefined &&
    (ALLOWED_HOSTS === null || ALLOWED_HOSTS.includes(host))
  );
}

/**
 * Whether an address is a picture we proxy. It must be a public web address:
 * http or https on the usual ports, with a real hostname that is never an IP
 * address, `localhost` or an internal name. This is the same rule every
 * outbound fetch follows (see `safe-fetch.ts`). The host must also be one the
 * app allows.
 *
 * @param value - the address to check
 * @returns true when the address can be proxied
 */
export function isProxyableUrl(value: string): boolean {
  return isPublicWebUrl(value) && isAllowedHost(value);
}
