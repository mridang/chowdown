/**
 * @packageDocumentation
 *
 * The second argument Next.js hands a route handler whose path has a dynamic segment:
 * the segment values, as a promise, which the handler reads with `await`.
 */

/** The route context for a path that ends in `[id]`, such as `/api/<collection>/:id`. */
export interface IdContext {
  /** The `id` segment, as a promise. */
  readonly params: Promise<{ readonly id: string }>;
}

/**
 * The second argument that Next hands any route handler: the dynamic segments, as a
 * promise, or nothing for a static path. The controller framework passes it through to
 * each endpoint's context builder.
 */
export interface RouteContext {
  /** The dynamic segment values, as a promise. It is absent for a static path. */
  readonly params?: Promise<Readonly<Record<string, string>>>;
}
