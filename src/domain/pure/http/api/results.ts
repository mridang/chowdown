/**
 * @packageDocumentation
 *
 * The success vocabulary that an endpoint's `encode` returns to say what happened. It
 * is the mirror of `problems`, which says what went wrong. An endpoint builds one of
 * these, and the controller renders the HTTP in one place. `ok` returns a body.
 * `created` returns a resource at a location: a 201 plus an absolute `Location` header,
 * which the controller derives from the request origin. `noContent` returns an empty
 * 204. `page` returns one page of a list, and the controller builds the
 * `{ self, next, items }` body and its cursor links. No endpoint assembles a status, a
 * `Location` or a page URL by hand.
 */

import type { ApiResponse } from '@/domain/pure/http/api/controller';
import type { CursorPosition } from '@/domain/pure/http/api/pagination';

/** Extra response headers, which every result can carry. */
type Headers = Readonly<Record<string, string>>;

/**
 * A 200 with a JSON body. `location`, a path on this app, adds an absolute `Location`
 * header without changing the status. An idempotent create uses it to return the
 * resource that already existed.
 *
 * @param body - the JSON body
 * @param options - extra headers, and a location
 * @returns the result
 */
export function ok<T>(
  body: T,
  options: { readonly headers?: Headers; readonly location?: string } = {},
): ApiResponse<T> {
  return { body, headers: options.headers, location: options.location };
}

/**
 * A 201 for a resource that was just created. The controller turns `location` into an
 * absolute `Location` header against the app's public origin, so handlers never build
 * the URL themselves.
 *
 * @param body - the JSON body
 * @param location - a path on this app, such as `/api/feeds/42`
 * @param headers - extra headers
 * @returns the result
 */
export function created<T>(
  body: T,
  location: string,
  headers?: Headers,
): ApiResponse<T> {
  return { status: 201, body, location, headers };
}

/**
 * A 202 for work that started but has not finished. `body` says where it stands, and
 * `location`, a path on this app, is where to watch it.
 *
 * @param body - the JSON body
 * @param location - a path on this app where the work can be watched
 * @param headers - extra headers
 * @returns the result
 */
export function accepted<T>(
  body: T,
  location: string,
  headers?: Headers,
): ApiResponse<T> {
  return { status: 202, body, location, headers };
}

/**
 * An empty 204, for a request that succeeded with nothing to return.
 *
 * @param headers - extra headers
 * @returns the result
 */
export function noContent(headers?: Headers): ApiResponse<never> {
  return { status: 204, headers };
}

/**
 * One page of a list. The controller builds the response body `{ self, next?, items }`
 * and the `self` and `next` links from the request and the `next` cursor. That keeps
 * paging URLs in the framework, not in the handler.
 *
 * @param items - the items on this page
 * @param next - the position where the following page starts, when more follow
 * @param headers - extra headers
 * @returns the result
 */
export function page<T>(
  items: readonly T[],
  next?: CursorPosition,
  headers?: Headers,
): ApiResponse<unknown> {
  return { page: { items, next }, headers };
}
