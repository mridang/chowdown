/**
 * @packageDocumentation
 *
 * A small controller framework for the REST API, built on the pure JSON and problem
 * primitives in this package. A route registers typed endpoints. Each endpoint has an
 * optional `decode` (request to input), a `handle` (input to output) and an optional
 * `encode` (output to response). The controller wires the pipeline: it builds the
 * per-request context, decodes the request (a thrown problem becomes the 4xx), handles
 * it, and encodes the result to a `Response`, JSON 200 by default. A thrown `Response`,
 * which is a problem, is sent as it is. Any other thrown value becomes a 500 problem
 * through `onError`. A method with no endpoint is not mounted, so Next answers it with
 * a 405. This is the one Next-aware seam over the pure primitives, so endpoints hold
 * no framework code and grow without touching the route file, which only mounts
 * `handlers()`.
 */

import { problem } from '@/domain/pure/http/api/problem';
import { encodeCursor } from '@/domain/pure/http/api/pagination';
import { appOrigins } from '@/lib/cloudflare';
import type { CursorPosition } from '@/domain/pure/http/api/pagination';
import type { RouteContext } from '@/domain/pure/http/api/route-context';

/** The HTTP methods an endpoint can answer. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * How an endpoint's output becomes a response. An endpoint builds one with the success
 * vocabulary in `./results` (`ok`, `created`, `noContent`, `page`) rather than filling
 * these fields by hand. The controller renders the status, the absolute `Location` and
 * the page body in one place.
 */
export interface ApiResponse<Output> {
  /** The status code. It is 200 by default, or 204 when there is no body. */
  readonly status?: number;
  /** The JSON body. Omit it for an empty response. */
  readonly body?: Output;
  /** Extra response headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * A path on this app. The controller makes it an absolute `Location` header against
   * the app's public origin. The status is whatever the result sets (`created` makes it
   * 201), so this header can ride a 200 too.
   */
  readonly location?: string;
  /**
   * One page of a list. The controller builds the `{ self, next?, items }` body and its
   * cursor links from the request, so no handler builds a paging URL.
   */
  readonly page?: {
    readonly items: readonly unknown[];
    readonly next?: CursorPosition;
  };
  /** An escape hatch: the response is sent as it is, for cookies, redirects and the like. */
  readonly response?: Response;
}

/** One endpoint: decode the request, handle it, encode the result. */
export interface Endpoint<Input, Output, Ctx> {
  /** The method this endpoint answers. */
  readonly method: HttpMethod;
  /**
   * Turn the request into typed input. Throw a problem `Response` for a 4xx.
   *
   * @param request - the request
   * @param ctx - the per-request context
   * @returns the typed input, or a promise of it
   */
  decode?(request: Request, ctx: Ctx): Promise<Input> | Input;
  /**
   * The business step.
   *
   * @param input - the decoded input
   * @param ctx - the per-request context
   * @returns the output, or a promise of it
   */
  handle(input: Input, ctx: Ctx): Promise<Output> | Output;
  /**
   * Turn the output into a response. The wire body can differ from the output. Without
   * this, the output is sent as JSON with status 200.
   *
   * @param output - the output of `handle`
   * @param ctx - the per-request context
   * @returns the response, or the result that the controller renders
   */
  encode?(output: Output, ctx: Ctx): ApiResponse<unknown> | Response;
}

/** Options for a controller: how to build the context, and how to map an unknown error. */
export interface ApiControllerOptions<Ctx> {
  /** Build the per-request context. Throw a problem `Response` to refuse the request. */
  readonly context?: (
    request: Request,
    route: RouteContext,
  ) => Promise<Ctx> | Ctx;
  /** Map an unexpected thrown value to a problem. The default is a 500 that leaks nothing. */
  readonly onError?: (error: unknown) => Response;
}

/** The handler Next mounts: the request plus its optional route context. */
export type RouteHandler = (
  request: Request,
  route?: RouteContext,
) => Promise<Response>;

/**
 * A 500 problem that leaks nothing about the cause.
 *
 * @returns the response
 */
function serverError(): Response {
  return problem(
    500,
    '/problems/internal',
    'Internal server error',
    'Something went wrong.',
  );
}

/** The wire body of a page: the current URL, the next page's URL, and the items. */
interface PageBody {
  readonly self: string;
  readonly next?: string;
  readonly items: readonly unknown[];
}

/**
 * The response body for a `page` result. `self` is the request's own absolute URL on
 * the app's public origin. `next` is the same URL with the cursor swapped for the one
 * that starts the following page. The handler only computes the `next` position and
 * never a URL.
 *
 * @param request - the request
 * @param page - the page from the endpoint's result
 * @returns the wire body
 */
function pageBody(
  request: Request,
  page: NonNullable<ApiResponse<unknown>['page']>,
): PageBody {
  const url = new URL(request.url);
  const origin = appOrigins.of(request);
  const self = `${origin}${url.pathname}${url.search}`;
  if (!page.next) {
    return { self, items: page.items };
  }
  const query = new URLSearchParams(url.search);
  query.set('cursor', encodeCursor(page.next));
  return {
    self,
    next: `${origin}${url.pathname}?${query.toString()}`,
    items: page.items,
  };
}

/**
 * Build a `Response` from an endpoint's result. The request is needed to resolve a
 * relative `location` and the paging URLs against the app's origin.
 *
 * @param result - the result, or a response sent as it is
 * @param request - the request
 * @returns the response
 */
function toResponse(
  result: ApiResponse<unknown> | Response,
  request: Request,
): Response {
  if (result instanceof Response) {
    return result;
  }
  if (result.response) {
    return result.response;
  }
  const headers = new Headers(result.headers);
  if (result.location !== undefined) {
    headers.set('Location', `${appOrigins.of(request)}${result.location}`);
  }
  const body =
    result.page === undefined ? result.body : pageBody(request, result.page);
  const status = result.status ?? (body === undefined ? 204 : 200);
  if (body === undefined) {
    return new Response(null, { status, headers });
  }
  return Response.json(body, { status, headers });
}

/**
 * Registers typed endpoints and mounts them as Next route handlers. `Ctx` is the
 * per-request context that the `context` option builds, which is the raw request by
 * default.
 */
export class ApiController<Ctx = Request> {
  readonly #options: ApiControllerOptions<Ctx>;
  #endpoints = new Map<HttpMethod, Endpoint<unknown, unknown, Ctx>>();

  /**
   * Create a controller. With no options the context is the raw request, and an
   * unexpected error becomes a 500.
   *
   * @param options - how to build the context and how to map unknown errors
   */
  constructor(options: ApiControllerOptions<Ctx> = {}) {
    this.#options = options;
  }

  /**
   * Register an endpoint for its method. A later endpoint for the same method replaces
   * the earlier one.
   *
   * @param endpoint - the endpoint
   * @returns this controller, for chaining
   */
  on<Input, Output>(endpoint: Endpoint<Input, Output, Ctx>): this {
    this.#endpoints = new Map([
      ...this.#endpoints,
      [endpoint.method, endpoint],
    ]);
    return this;
  }

  /**
   * Run one endpoint through the pipeline: the context, decode, handle, encode, then
   * the response.
   *
   * @param endpoint - the endpoint to run
   * @param request - the request
   * @param route - the route context
   * @returns the response
   */
  async #run(
    endpoint: Endpoint<unknown, unknown, Ctx>,
    request: Request,
    route: RouteContext,
  ): Promise<Response> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- without a context factory the request itself is the context, which is what Ctx defaults to
      const ctx = (
        this.#options.context
          ? await this.#options.context(request, route)
          : request
      ) as Ctx;
      const input = endpoint.decode
        ? await endpoint.decode(request, ctx)
        : null;
      const output = await endpoint.handle(input, ctx);
      const result: ApiResponse<unknown> | Response = endpoint.encode
        ? endpoint.encode(output, ctx)
        : { body: output };
      return toResponse(result, request);
    } catch (error) {
      // A thrown problem response (bad input, a refusal) is the answer.
      if (error instanceof Response) {
        return error;
      }
      return (this.#options.onError ?? serverError)(error);
    }
  }

  /**
   * The Next route handlers, one per registered method. The map is typed whole, so a
   * route can `export const { POST } = controller.handlers()`, and only the registered
   * methods are present.
   *
   * @returns the handlers, by method
   */
  handlers(): Record<HttpMethod, RouteHandler> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the map is typed whole so a route can destructure the one method it exports; only the registered methods are present
    return Object.fromEntries(
      Array.from(
        this.#endpoints,
        ([method, endpoint]): [HttpMethod, RouteHandler] => [
          method,
          async (request, route = {}) => this.#run(endpoint, request, route),
        ],
      ),
    ) as Record<HttpMethod, RouteHandler>;
  }
}
