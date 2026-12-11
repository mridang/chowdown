/**
 * @packageDocumentation
 *
 * How the OAuth server reads a connecting app's metadata document. The shared
 * library's own transport is Node-only, so this one uses `fetch`: the address
 * must be an HTTPS address of a named public host (never an IP literal),
 * redirects are never followed, the wait is bounded, and the answer is cut off
 * at a small size. Workers cannot reach private addresses, which is what the
 * DNS pinning of the Node transport guards against.
 */

import { isPublicWebUrl } from '@/utils/url';
import type { OAuthClientMetadata } from '@/lib/oauth';

/** The most a metadata document may weigh. */
export const MAX_METADATA_BYTES = 65_536;

/** How long to wait for a document. */
export const METADATA_TIMEOUT_MS = 5000;

/** The `fetchResource` the OAuth server is given for client metadata documents. */
export type MetadataFetch = OAuthClientMetadata['fetchResource'];

/**
 * Make the fetcher.
 *
 * @param fetcher - the `fetch` to ask with
 * @returns the function the OAuth server calls for a document
 */
export function createMetadataFetch(
  fetcher: typeof fetch = fetch,
): MetadataFetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== 'https:' || !isPublicWebUrl(url.href)) {
      return new Response(null, { status: 400 });
    }
    const response = await fetcher(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
    });
    const body = await response.arrayBuffer();
    return body.byteLength > MAX_METADATA_BYTES
      ? new Response(null, { status: 502 })
      : new Response(body, {
          status: response.status,
          headers: response.headers,
        });
  };
}
