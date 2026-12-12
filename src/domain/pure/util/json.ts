/**
 * @packageDocumentation
 *
 * Throw-free JSON parsing. Upstream responses are untrusted, so callers
 * branch on a discriminated result instead of wrapping every parse in a
 * try/catch (which forces a mutable `let`).
 */

/** The outcome of {@link safeJsonParse}: either the parsed value or the parser's error. @public */
export type JsonParseResult =
  | {
      readonly ok: true;
      /** The parsed value. */
      readonly value: unknown;
    }
  | {
      readonly ok: false;
      /** The parser's message. */
      readonly error: string;
    };

/**
 * Parse `text` as JSON without throwing.
 *
 * @param text - the text to parse
 * @returns `{ ok: true, value }` on success, `{ ok: false, error }` with the
 * parser's message otherwise
 * @public
 */
export function safeJsonParse(text: string): JsonParseResult {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Whether a parsed JSON value is a plain object. An array and `null` are not.
 *
 * @param value - the parsed value to check
 * @returns true for a plain object
 */
export function isObject(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
