/**
 * @packageDocumentation
 *
 * The primitives for cursor-paginated list endpoints. The cursor is an opaque, URL
 * safe token that a client passes back unchanged. Inside it is the sort key and id of
 * the last item on the previous page, so the next page starts right after that item,
 * even if items were added or removed in the meantime. These are the pure pieces a
 * handler uses to compute a page: validate the `limit`, decode an incoming cursor, and
 * slice the next page off a sorted list. The controller turns the resulting
 * {@link Slice} into the wire body (`{ self, next, items }`) and its links, see the
 * `page` result in `./results`, so URL building lives in one place.
 */

import { problems } from '@/domain/pure/http/api/problem';
import { base64 } from '@/utils/base64';

/** The default page size when the client asks for none. */
export const DEFAULT_LIMIT = 20;

/** The largest page a client can ask for. */
export const MAX_LIMIT = 100;

/** Where a page starts after: the sort key and id of the previous page's last item. */
export interface CursorPosition {
  /** The sort key of the item. */
  readonly key: string;
  /** The id of the item, which with the key gives the exact position. */
  readonly id: string;
}

/**
 * Encode a position as an opaque URL safe token.
 *
 * @param position - the position to encode
 * @returns the token
 */
export function encodeCursor(position: CursorPosition): string {
  const json = JSON.stringify([position.key, position.id]);
  const bytes = new TextEncoder().encode(json);
  return base64.encodeUrl(bytes);
}

/**
 * Decode a cursor, or return undefined when it is not one this server issued.
 *
 * @param cursor - the token that the client passed back
 * @returns the position, or undefined
 */
export function decodeCursor(cursor: string): CursorPosition | undefined {
  try {
    const bytes = base64.decodeUrl(cursor);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      typeof parsed[1] === 'string'
    ) {
      return { key: parsed[0], id: parsed[1] };
    }
  } catch {
    // A token this server did not issue is treated as no cursor.
  }
  return undefined;
}

/**
 * The validated `limit` query parameter, or the 400 response to send for a bad one. A
 * missing value gets `fallback`. Anything that is not a whole number from 1 to
 * {@link MAX_LIMIT} is refused.
 *
 * @param raw - the raw query value, or null when the parameter is absent
 * @param fallback - the limit to use when none is given
 * @returns the limit, or a 400 response
 */
export function parseLimit(
  raw: string | null,
  fallback: number = DEFAULT_LIMIT,
): number | Response {
  if (raw === null) {
    return fallback;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) {
    return problems.badRequest(
      `limit must be a whole number from 1 to ${MAX_LIMIT}.`,
    );
  }
  return n;
}

/** One page of already sorted items, with the position of the last one when more follow. */
export interface Slice<T> {
  /** The items on this page. */
  readonly items: readonly T[];
  /** The position of the last item, when more follow. */
  readonly next?: CursorPosition;
}

/**
 * Take the page that follows `after` from a sorted list. `positionOf` reads an item's
 * cursor position, and `compare` orders two positions the same way the list is sorted.
 * When `after` is undefined, the page starts at the top of the list.
 *
 * @param sorted - the items, already sorted
 * @param positionOf - reads the cursor position of an item
 * @param compare - orders two positions
 * @param after - the position the previous page ended at, if any
 * @param limit - the most items on the page
 * @returns the page
 */
export function sliceAfter<T>(
  sorted: readonly T[],
  positionOf: (item: T) => CursorPosition,
  compare: (a: CursorPosition, b: CursorPosition) => number,
  after: CursorPosition | undefined,
  limit: number,
): Slice<T> {
  const rest = after
    ? sorted.filter((item) => compare(positionOf(item), after) > 0)
    : sorted;
  const items = rest.slice(0, limit);
  const last = items.at(-1);
  const next = rest.length > limit && last ? positionOf(last) : undefined;
  return { items, next };
}
