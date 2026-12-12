/**
 * @packageDocumentation
 *
 * Entity tags for optimistic concurrency and cheap re-reads. A tag is a hash of a
 * resource's content, so it changes exactly when the content does. `If-Match` on a
 * write refuses with 412 when the resource changed in the meantime. `If-None-Match` on
 * a read answers 304 when nothing changed. This is only the generic HTTP machinery.
 * How a given resource derives its tag, and any per-representation variants, belongs
 * to that resource's domain.
 */

/** The weak-validator marker at the start of an entity tag. */
const WEAK_MARKER = /^W\//u;

/**
 * A strong entity tag for some text: the quoted first 16 hex digits of its SHA-256.
 *
 * @param text - the text to tag
 * @returns the quoted tag
 */
export async function entityTag(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  const hex = [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `"${hex}"`;
}

/**
 * The tags in an `If-Match` or `If-None-Match` header, with weak markers removed and
 * empty entries dropped.
 *
 * @param header - the header value
 * @returns the tags
 */
function tagsIn(header: string): readonly string[] {
  return header
    .split(',')
    .map((t) => t.trim().replace(WEAK_MARKER, ''))
    .filter(Boolean);
}

/**
 * Whether an `If-Match` header allows a write against `current`. An absent header
 * allows it, and `*` allows any current tag.
 *
 * @param header - the header value, or null when the header is absent
 * @param current - the current tag of the resource
 * @returns true when the write can go ahead
 */
export function ifMatchSatisfied(
  header: string | null,
  current: string,
): boolean {
  if (header === null) {
    return true;
  }
  const tags = tagsIn(header);
  return tags.includes('*') || tags.includes(current);
}

/**
 * Whether an `If-None-Match` header says the client already has `current`, so the
 * server can answer 304. `*` counts as a match for any current tag.
 *
 * @param header - the header value, or null when the header is absent
 * @param current - the current tag of the resource
 * @returns true when the client's copy is current
 */
export function ifNoneMatchHit(
  header: string | null,
  current: string,
): boolean {
  if (header === null) {
    return false;
  }
  const tags = tagsIn(header);
  return tags.includes('*') || tags.includes(current);
}
