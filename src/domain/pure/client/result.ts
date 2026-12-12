/**
 * @packageDocumentation
 *
 * The outcome of one API call. It holds the decoded value on success, or a
 * failure message on error. Both forms keep the raw response body, and both
 * keep the HTTP status when a response arrived. Callers branch on `ok`, because
 * a client reports HTTP and decode errors as values rather than throwing them.
 */

/**
 * A successful or failed API call. Branch on `ok` before reading `value` or
 * `error`.
 * @public
 */
export type Result<T> =
  | {
      /** True when the call succeeded and `value` holds the decoded body. */
      readonly ok: true;
      /** The response body after it passed the schema. */
      readonly value: T;
      /** The response body exactly as it was received. */
      readonly raw: string;
      /** The HTTP status code of the response. */
      readonly status: number;
    }
  | {
      /** False when the call failed, whether at HTTP, JSON or schema level. */
      readonly ok: false;
      /** A short reason for the failure, such as `http 404` or a parse message. */
      readonly error: string;
      /** The response body as it was received, or empty when none arrived. */
      readonly raw: string;
      /** The HTTP status, when a response arrived before the failure. */
      readonly status?: number;
    };
