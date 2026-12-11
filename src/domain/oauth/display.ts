/**
 * @packageDocumentation
 *
 * How a connecting app is described to the person who has to approve it. The
 * approval screen is the only defence against a look-alike app asking for a
 * token that can change their data, so everything an app says about itself is
 * cleaned before it is shown, and what we know for sure (the domain its
 * `client_id` lives on) is shown next to what it merely claims (its name).
 *
 * Nothing here renders HTML: the functions return plain text, and React escapes
 * it. They are pure so the rules can be tested without a page.
 */

import { SCOPE_TEXT } from '@/domain/mcp/app';
import { parseUrl } from '@/utils/url';

/** The longest client name we show. */
export const MAX_DISPLAY_NAME_LENGTH = 100;

/** What the screen calls a client that gave no usable name. */
export const NEUTRAL_CLIENT_NAME = 'An unnamed app';

/**
 * Characters with no business in a name: controls (`Cc`), formatting such as
 * bidi overrides and isolates, zero-width spaces and joiners, the BOM and tag
 * characters (`Cf`), surrogates and private-use or unassigned code points. They
 * are invisible or reorder the text around them, which is how a name is made to
 * read as something it is not.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;

const segmenter = new Intl.Segmenter();

/**
 * Clean a name a client gave for itself so it is safe to show: Unicode
 * normalised (NFKC, so full-width and ligature look-alikes become the plain
 * letters), invisible and direction-changing characters removed, runs of
 * whitespace (line breaks included) collapsed to one space, trimmed, and cut to
 * `maxLength` characters (whole characters, never half of an emoji). Returns
 * `fallback` when nothing is left or the input was not text.
 */
export function sanitiseDisplayName(
  raw: unknown,
  fallback: string,
  maxLength: number = MAX_DISPLAY_NAME_LENGTH,
): string {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const cleaned = raw
    .normalize('NFKC')
    // Line and paragraph separators and tabs are whitespace, not invisible;
    // turn them into spaces before the invisible characters are dropped.
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(INVISIBLE, '')
    .trim();
  const capped = [...segmenter.segment(cleaned)]
    .slice(0, maxLength)
    .map((part) => part.segment)
    .join('')
    .trim();
  return capped || fallback;
}

/**
 * What we know about who an app is. An app whose `client_id` is an https URL
 * is identified by the domain that hosts it (only the owner of a domain can
 * publish there). Any other app registered itself anonymously, so nothing
 * about it is verified.
 */
export type ClientIdentity =
  | { readonly kind: 'domain'; readonly domain: string }
  | { readonly kind: 'unverified' };

/**
 * Who an app is, from its client id.
 *
 * @param client - the client's id, and whether it is a metadata-document URL
 * @returns the domain when the id is an https URL, otherwise unverified
 */
export function clientIdentity(
  client: Readonly<{ clientId: string; kind: 'cimd' | 'dcr' }>,
): ClientIdentity {
  const url = client.kind === 'cimd' ? parseUrl(client.clientId) : undefined;
  return url ? { kind: 'domain', domain: url.host } : { kind: 'unverified' };
}

/** The plain-words description of each requested scope; an unknown scope is shown as it is. */
export function describeScopes(scopes: readonly string[]): readonly string[] {
  return scopes.map((scope) => SCOPE_TEXT[scope] ?? scope);
}
