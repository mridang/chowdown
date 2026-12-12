/**
 * @packageDocumentation
 *
 * Error responses for the REST API, as RFC 9457 problem details
 * (`application/problem+json`). Every 4xx and 5xx the API sends has this shape. `type`
 * is a relative URI that names the kind of problem. It identifies the problem, and it
 * does not need to resolve. Details are written for API clients and never include
 * stack traces or internals. These functions build plain `Response`s, so the module is
 * a pure library with no framework dependency. The controller in `./controller`
 * returns them unchanged.
 */

/** The members of a problem document. */
export interface ProblemBody {
  /** The relative URI that names the kind of problem. */
  readonly type: string;
  /** A short title for the kind of problem. */
  readonly title: string;
  /** The HTTP status code. */
  readonly status: number;
  /** A sentence that says what went wrong for this request. */
  readonly detail?: string;
  /** Extension member: per-field validation messages. */
  readonly errors?: readonly string[];
}

/**
 * Build a problem response. Problem responses are never cached.
 *
 * @param status - the HTTP status code
 * @param type - the relative URI that names the kind of problem
 * @param title - a short title for the kind of problem
 * @param detail - a sentence about this request, if there is one
 * @param extra - validation errors, and extra headers to add
 * @returns the response
 */
export function problem(
  status: number,
  type: string,
  title: string,
  detail?: string,
  extra: {
    readonly errors?: readonly string[];
    readonly headers?: Readonly<Record<string, string>>;
  } = {},
): Response {
  const body: ProblemBody = {
    type,
    title,
    status,
    ...(detail ? { detail } : {}),
    ...(extra.errors && extra.errors.length > 0
      ? { errors: extra.errors }
      : {}),
  };
  return Response.json(body, {
    status,
    headers: {
      'Content-Type': 'application/problem+json',
      'Cache-Control': 'no-store',
      ...extra.headers,
    },
  });
}

/** The standard problems, so every route words them the same way. */
export const problems = {
  /** The 401 for a request with no valid sign-in. */
  unauthorized: () =>
    problem(401, '/problems/unauthorized', 'Unauthorized', 'Sign in first.'),

  /**
   * The 429 with a `Retry-After` header.
   *
   * @param detail - what the caller is told
   * @param retryAfterSeconds - how long the caller is told to wait
   * @returns the response
   */
  rateLimited: (detail: string, retryAfterSeconds: number) =>
    problem(429, '/problems/rate-limited', 'Too many requests', detail, {
      headers: { 'Retry-After': String(retryAfterSeconds) },
    }),

  /**
   * The 403 for a request that is signed in but not allowed.
   *
   * @param detail - what the caller is told
   * @returns the response
   */
  forbidden: (detail: string) =>
    problem(403, '/problems/forbidden', 'Forbidden', detail),

  /**
   * The 404 for a resource that does not exist.
   *
   * @param what - the kind of resource, which completes "No such ..."
   * @returns the response
   */
  notFound: (what: string) =>
    problem(404, '/problems/not-found', 'Not found', `No such ${what}.`),

  /**
   * The 400 for a request that is malformed or invalid.
   *
   * @param detail - what is wrong
   * @param errors - per-field validation messages
   * @returns the response
   */
  badRequest: (detail: string, errors?: readonly string[]) =>
    problem(400, '/problems/bad-request', 'Bad request', detail, { errors }),

  /**
   * The 415 for a body sent in the wrong media type.
   *
   * @param expected - the media types that are accepted
   * @returns the response
   */
  unsupportedMediaType: (expected: string) =>
    problem(
      415,
      '/problems/unsupported-media-type',
      'Unsupported media type',
      `Send the request body as ${expected}.`,
    ),

  /** The 412 for a write whose `If-Match` no longer matches the resource. */
  preconditionFailed: () =>
    problem(
      412,
      '/problems/precondition-failed',
      'Precondition failed',
      'The resource changed since you last read it. Fetch it again and retry.',
    ),
};
