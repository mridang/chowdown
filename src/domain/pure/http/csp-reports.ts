/**
 * @packageDocumentation
 *
 * Reading the reports browsers send about this site. Two formats arrive at the same
 * address: the Reporting API format (`application/reports+json`, a list of
 * `{ type, url, body }`) and the older CSP format (`application/csp-report`, one
 * `{ "csp-report": { ... } }`). Each report is boiled down to a few short facts.
 * Query strings and fragments are cut off, because an address on this site can
 * carry a sign-in code or a search. Reports caused by browser extensions are left
 * out, since extensions inject scripts and styles into pages and each one would
 * otherwise count as a fault in the site. Reports come from anyone's browser, or from
 * someone pretending to be one, so nothing in them is trusted, and every field is cut
 * short and made printable before it is logged.
 */

/** One report, reduced to what is worth a log line. */
export interface ReportSummary {
  /** The report type, such as `csp-violation`, `deprecation` or `permissions-policy-violation`. */
  readonly type: string;
  /** The page the report is about, as a path only. */
  readonly page: string;
  /** What was blocked: a keyword such as `inline`, `eval` or `trusted-types-sink`, or an origin. */
  readonly blocked: string;
  /** The directive that was violated, such as `script-src-elem` or `require-trusted-types-for`. */
  readonly directive: string;
  /** Either `enforce` or `report`. */
  readonly disposition: string;
  /** The start of the offending code, when the browser gave it. */
  readonly sample: string;
  /** Where the code came from: a path and a line number, when the browser said. */
  readonly source: string;
}

/** The keywords a browser reports for a block, instead of an address. */
const BLOCKED_KEYWORD = /^(?:inline|eval|self|trusted-types-sink|wasm-eval)$/u;

/** The most reports taken from one request. Anything beyond it is ignored. */
export const MAX_REPORTS_PER_REQUEST = 20;

/** The schemes extensions use for their own addresses. */
const EXTENSION_SCHEME =
  /^(?:chrome|moz|safari|safari-web|ms-browser|edge)-extension:/iu;

/**
 * Whether a value is a JSON object, which means neither an array nor null.
 *
 * @param value - the value to test
 * @returns true for a JSON object
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The value as text, cut to `limit` characters and printable only. Anything that is
 * not text becomes an empty string.
 *
 * @param value - the value to clean
 * @param limit - the most characters to keep
 * @returns the cleaned text
 */
function short(value: unknown, limit: number): string {
  if (typeof value !== 'string') {
    return '';
  }
  // A line break can look like a second log line, so control characters become spaces.
  const head = value.slice(0, limit * 2);
  const printable = Array.from(head, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || code === 127 ? ' ' : char;
  }).join('');
  return printable.replaceAll(/\s+/gu, ' ').trim().slice(0, limit);
}

/**
 * The first of `keys` in `body` that holds text, or an empty string when none does.
 *
 * @param body - the report body
 * @param keys - the field names to try, in order
 * @returns the text found
 */
function field(
  body: Readonly<Record<string, unknown>>,
  ...keys: readonly string[]
): string {
  return (
    keys
      .map((key) => body[key])
      .find((v): v is string => typeof v === 'string') ?? ''
  );
}

/**
 * The path of an address, without its origin, query or fragment. It is cut to 200
 * characters. An empty string is returned when the text is not an address.
 *
 * @param address - the address text
 * @returns the path
 */
function pathOf(address: string): string {
  try {
    return new URL(address).pathname.slice(0, 200);
  } catch {
    return '';
  }
}

/**
 * What a blocked address says about the block without the address itself: a keyword
 * such as `inline`, `eval` or `self`, or just the origin.
 *
 * @param address - the blocked address, or keyword
 * @returns the description
 */
function blockedOf(address: string): string {
  if (address === '' || BLOCKED_KEYWORD.test(address)) {
    return address;
  }
  try {
    const { origin, protocol } = new URL(address);
    return origin === 'null' ? protocol : origin;
  } catch {
    return short(address, 40);
  }
}

/**
 * Whether a report was caused by a browser extension. Such a report says nothing
 * about the site.
 *
 * @param body - the report body
 * @returns true when an extension caused it
 */
function fromExtension(body: Readonly<Record<string, unknown>>): boolean {
  return [
    field(body, 'blockedURL', 'blocked-uri'),
    field(body, 'sourceFile', 'source-file'),
  ].some((address) => EXTENSION_SCHEME.test(address));
}

/**
 * Boil one report body down to the short summary that gets logged.
 *
 * @param type - the report type
 * @param body - the report body
 * @returns the summary
 */
function summarise(
  type: string,
  body: Readonly<Record<string, unknown>>,
): ReportSummary {
  return {
    type: short(type, 40) || 'unknown',
    page: pathOf(field(body, 'documentURL', 'document-uri')),
    blocked: blockedOf(field(body, 'blockedURL', 'blocked-uri')),
    directive: short(
      field(
        body,
        'effectiveDirective',
        'effective-directive',
        'violated-directive',
      ),
      60,
    ),
    disposition: short(field(body, 'disposition'), 10),
    sample: short(field(body, 'sample', 'script-sample'), 80),
    source: [
      pathOf(field(body, 'sourceFile', 'source-file')),
      field(body, 'lineNumber', 'line-number') ||
        (typeof body['lineNumber'] === 'number'
          ? String(body['lineNumber'])
          : ''),
    ]
      .filter(Boolean)
      .join(':'),
  };
}

/**
 * The single report in the one-report (CSP) format, if the body is one.
 *
 * @param body - the parsed request body
 * @returns the report as a list of one entry, or an empty list
 */
function singleReport(
  body: unknown,
): readonly (readonly [string, Readonly<Record<string, unknown>>])[] {
  return isRecord(body) && isRecord(body['csp-report'])
    ? [['csp-violation', body['csp-report']]]
    : [];
}

/**
 * The reports in a request body, whichever format it came in, as summaries. Reports
 * caused by an extension are left out. At most {@link MAX_REPORTS_PER_REQUEST} are
 * kept, and anything that is not a report is ignored.
 *
 * @param body - the parsed request body
 * @returns the summaries
 */
export function summariseReports(body: unknown): readonly ReportSummary[] {
  const entries: readonly (readonly [
    string,
    Readonly<Record<string, unknown>>,
  ])[] = Array.isArray(body)
    ? body.flatMap((entry): [string, Readonly<Record<string, unknown>>][] =>
        isRecord(entry) && isRecord(entry['body'])
          ? [[short(entry['type'], 40), entry['body']]]
          : [],
      )
    : singleReport(body);
  return entries
    .slice(0, MAX_REPORTS_PER_REQUEST)
    .flatMap(([type, report]) =>
      fromExtension(report) ? [] : [summarise(type, report)],
    );
}
