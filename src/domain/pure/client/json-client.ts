/**
 * @packageDocumentation
 *
 * A small JSON-over-HTTP client. It builds the URL, fetches through a `fetch`
 * that the caller can inject, reads the body once, and decodes it with a Zod
 * schema. HTTP errors, invalid JSON, schema mismatches and successes all come
 * back as a {@link Result}, so a call does not reject for any of them. A service
 * client built on this one only maps a path, a query and a schema to typed
 * results.
 * @public
 */

import { safeJsonParse } from '@/domain/pure/util/json';
import type { ZodType } from 'zod';

import type { Result } from '@/domain/pure/client/result';

/**
 * One request to send. The path is appended to the client's base URL, and the
 * query, when present, is encoded into the search string.
 */
export interface JsonRequest {
  /** The path to append to the base URL, such as `/recipes/1`. */
  readonly path: string;
  /** Query parameters to encode into the URL. Omit it when there are none. */
  readonly query?: Readonly<Record<string, string>>;
  /** Extra options passed to `fetch`, such as the method, headers or body. */
  readonly init?: RequestInit;
}

/**
 * Sends JSON requests to one base URL and decodes each response with a Zod
 * schema. A failed HTTP call, a bad body or a schema mismatch returns a
 * `Result` with `ok: false` rather than throwing. An invalid base URL is the
 * exception: it still throws when a request is built.
 * @public
 */
export class JsonClient {
  /**
   * Make a client for one base URL.
   * @param baseUrl - The URL that every request path is appended to.
   * @param fetcher - The function that performs the HTTP call. Defaults to the global `fetch`, and tests pass a stand-in.
   */
  public constructor(
    private readonly baseUrl: string,
    private readonly fetcher: typeof fetch = globalThis.fetch,
  ) {}

  /**
   * Fetch `req` and decode the body with `schema`. The body is read exactly
   * once, and its status is kept on every outcome that had a response.
   * @param req - The path, query and fetch options to send.
   * @param schema - The Zod schema the parsed JSON must match.
   * @returns The decoded value on success, or the failure with its raw body.
   */
  public async request<T>(
    req: JsonRequest,
    schema: ZodType<T>,
  ): Promise<Result<T>> {
    const target = new URL(this.baseUrl + req.path);
    const url = req.query
      ? new URL(`?${new URLSearchParams(req.query).toString()}`, target)
      : target;
    try {
      return await this.decode(await this.fetcher(url, req.init), schema);
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        raw: '',
      };
    }
  }

  /**
   * Read the body of `response` once, check its status, parse it as JSON and
   * validate it with `schema`. The status is kept on every outcome, and a read
   * that fails is reported as a failure rather than thrown.
   * @param response - The response from the fetch call.
   * @param schema - The Zod schema the parsed JSON must match.
   */
  private async decode<T>(
    response: Response,
    schema: ZodType<T>,
  ): Promise<Result<T>> {
    const { status, ok } = response;
    try {
      const raw = await response.text();
      if (!ok) {
        return { ok: false, error: `http ${status}`, raw, status };
      }
      const parsed = safeJsonParse(raw);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error, raw, status };
      }
      const decoded = schema.safeParse(parsed.value);
      return decoded.success
        ? { ok: true, value: decoded.data, raw, status }
        : { ok: false, error: decoded.error.message, raw, status };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        raw: '',
        status,
      };
    }
  }
}
