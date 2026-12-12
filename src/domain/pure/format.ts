/**
 * @packageDocumentation
 *
 * Locale-aware text helpers built on the standard `Intl` APIs, so ordering,
 * counts, dates and lists are right for real-world text ("Éclair" sorts with E,
 * "1 item" vs "2 items", "3 days ago") instead of relying on code-unit
 * comparisons and hand-rolled plural checks.
 *
 * Everything here uses one fixed locale, English. The interface text around
 * these values is English, so mixing in the visitor's locale would produce
 * half-translated sentences, and a fixed locale keeps server and browser output
 * identical (no hydration mismatches, stable API messages). Changing
 * {@link LOCALE} is the single switch if the app is ever translated.
 */

/** The locale used for all formatting. */
const LOCALE = 'en';

const collator = new Intl.Collator(LOCALE, {
  sensitivity: 'base',
  numeric: true,
});

/**
 * Compare two strings the way a person would alphabetize them. Accents and case
 * are ignored, so "Apple", "apple" and "Äpple" tie, and runs of digits compare as
 * numbers, so "Item 2" comes before "Item 10". Returns 0 for strings that differ
 * only by accent or case, so callers need to break ties themselves.
 *
 * @param a - the first string
 * @param b - the second string
 * @returns a negative number, zero or a positive number as `a` sorts before, with or after `b`
 */
export function compareText(a: string, b: string): number {
  return collator.compare(a, b);
}

/**
 * The UTF-16 code unit at `index`. A surrogate pair gives its high unit, as
 * `charCodeAt` would.
 *
 * @param text - the text to read
 * @param index - the position of the unit
 * @returns the code unit
 */
function unitAt(text: string, index: number): number {
  const point = text.codePointAt(index) ?? 0;
  return point > 0xff_ff
    ? 0xd8_00 + Math.floor((point - 0x1_00_00) / 0x4_00)
    : point;
}

/**
 * Three-way order of two strings by UTF-16 code unit, exactly as `<` and `>`
 * give it: no locale and no folding. Use it for keys that must sort as the
 * database does.
 *
 * @param x - the first string
 * @param y - the second string
 * @returns -1, 0 or 1 as `x` sorts before, equal to or after `y`
 */
export function compareCodeUnits(x: string, y: string): number {
  const shared = Math.min(x.length, y.length);
  const diff = Array.from(
    { length: shared },
    (_, index) => unitAt(x, index) - unitAt(y, index),
  ).find((gap) => gap !== 0);
  return Math.sign(diff ?? x.length - y.length);
}

/**
 * Fold text for searching: lower case with accents removed, so "creme" finds
 * "Crème brûlée". `Intl` can compare whole strings but cannot search for a
 * substring, so matching runs `includes` on this folded form.
 *
 * @param text - the text to fold
 * @returns the folded text
 */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/\p{M}+/gu, '')
    .toLowerCase();
}

const plurals = new Intl.PluralRules(LOCALE);
const counts = new Intl.NumberFormat(LOCALE);

/**
 * A count with its noun in the right plural form: `countOf(1, 'item')` is
 * "1 item", and `countOf(2, 'item')` is "2 items". Pass `many` for nouns that do
 * not just add an "s".
 *
 * @param n - the count
 * @param one - the noun in its singular form
 * @param many - the noun in its plural form, which is `one` with an "s" by default
 * @returns the count and the noun
 */
export function countOf(n: number, one: string, many = `${one}s`): string {
  return `${counts.format(n)} ${plurals.select(n) === 'one' ? one : many}`;
}

/**
 * A formatter that keeps at most `maxFractionDigits` decimal places.
 *
 * @param maxFractionDigits - the most decimal places to keep
 * @returns the number formatter
 */
const decimalFormat = (maxFractionDigits: number): Intl.NumberFormat =>
  new Intl.NumberFormat(LOCALE, {
    maximumFractionDigits: maxFractionDigits,
    useGrouping: false,
  });

/** Formatters built once for the precisions in common use (0 to 6 places). */
const COMMON_DECIMALS = Array.from({ length: 7 }, (_, places) =>
  decimalFormat(places),
);

/**
 * A plain decimal for a quantity: at most `maxFractionDigits` places, no
 * trailing zeros and no thousands separators, as in "0.5", "250" or "1.25".
 *
 * @param value - the number to format
 * @param maxFractionDigits - the most decimal places to keep, two by default
 * @returns the formatted number
 */
export function formatQuantityNumber(
  value: number,
  maxFractionDigits = 2,
): string {
  const format =
    COMMON_DECIMALS[maxFractionDigits] ?? decimalFormat(maxFractionDigits);
  return format.format(value);
}

/** Formats a gap in time in words, such as "yesterday" or "in 2 hours". */
const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

/** Seconds in each unit, largest first, for choosing how to say an age. */
const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/**
 * How long ago (or from now) a moment is, in words, such as "yesterday",
 * "3 days ago" or "in 2 hours". Anything within a minute is "now".
 *
 * @param when - the moment, as a `Date` or an ISO string
 * @param now - the moment to measure from, the current time by default
 * @returns the gap in words
 */
export function relativeTime(
  when: Date | string,
  now: Date = new Date(),
): string {
  const seconds = (new Date(when).getTime() - now.getTime()) / 1000;
  const magnitude = Math.abs(seconds);
  const found = UNITS.find(([, size]) => magnitude >= size);
  return found
    ? relative.format(Math.round(seconds / found[1]), found[0])
    : relative.format(0, 'second');
}

/** Joins items with "and". */
const andList = new Intl.ListFormat(LOCALE, {
  style: 'long',
  type: 'conjunction',
});
/** Joins items with "or". */
const orList = new Intl.ListFormat(LOCALE, {
  style: 'long',
  type: 'disjunction',
});

/**
 * Joins items into a list with "and", as in "a, b and c".
 *
 * @param items - the items to join
 * @returns the joined list
 */
export function listAnd(items: readonly string[]): string {
  return andList.format(items);
}

/**
 * Joins items into a list with "or", as in "a, b or c".
 *
 * @param items - the items to join
 * @returns the joined list
 */
export function listOr(items: readonly string[]): string {
  return orList.format(items);
}

/** A rating or score, always with one decimal place: "8.0", "7.4". */
const ratings = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** A size in gigabytes, one decimal place at most: "1.5 GB". */
const gigabytes = new Intl.NumberFormat(LOCALE, {
  style: 'unit',
  unit: 'gigabyte',
  unitDisplay: 'short',
  maximumFractionDigits: 1,
});

/** A size in whole megabytes: "640 MB". */
const megabytes = new Intl.NumberFormat(LOCALE, {
  style: 'unit',
  unit: 'megabyte',
  unitDisplay: 'short',
  maximumFractionDigits: 0,
});

/** A share of a whole (0.25) as a percentage with no decimals. */
const percents = new Intl.NumberFormat(LOCALE, {
  style: 'percent',
  maximumFractionDigits: 0,
});

/**
 * A rating or score with exactly one decimal place, as in "8.0".
 *
 * @param value - the rating to format
 * @returns the formatted rating
 */
export function formatRating(value: number): string {
  return ratings.format(value);
}

/**
 * A size in gigabytes, to one decimal place at most, as in "1.5 GB".
 *
 * @param gigabyteCount - the size in gigabytes
 * @returns the formatted size
 */
export function formatGigabytes(gigabyteCount: number): string {
  return gigabytes.format(gigabyteCount);
}

/**
 * A file size in bytes. It is shown in gigabytes from 1 GB up and in megabytes
 * below that, as in "640 MB".
 *
 * @param bytes - the size in bytes
 * @returns the formatted size
 */
export function formatSize(bytes: number): string {
  return bytes >= 1_000_000_000
    ? gigabytes.format(bytes / 1_000_000_000)
    : megabytes.format(bytes / 1_000_000);
}

/**
 * A fraction as a whole-number percentage: `formatPercent(0.256)` is "26%".
 *
 * @param fraction - the fraction to format, where 1 is the whole
 * @returns the formatted percentage
 */
export function formatPercent(fraction: number): string {
  return percents.format(fraction);
}

/** Writes an hour of the day (0 to 23) as a clock time: "07:00". */
const hours = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

/**
 * An hour of the day as a 24-hour clock time: `formatHour(7)` is "07:00".
 *
 * @param hour - the hour of the day, from 0 to 23
 * @returns the clock time
 */
export function formatHour(hour: number): string {
  return hours.format(Date.UTC(1970, 0, 1, hour));
}

/**
 * The locale for dates and times: English with the day before the month, as in
 * "1 November 2026", which is the order the interface already uses. It is
 * separate from {@link LOCALE} only for that reason.
 */
const DATE_LOCALE = 'en-GB';

const day = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

const timestamp = new Intl.DateTimeFormat(DATE_LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

/**
 * A day written out in full, in UTC so it reads the same in every time zone.
 * `formatDay('2026-11-01')` is "1 November 2026".
 *
 * @param when - an ISO date, an ISO timestamp, a number of milliseconds or a `Date`
 * @returns the day in words
 */
export function formatDay(when: Date | string | number): string {
  const date =
    typeof when === 'string' && when.length === 10 ? `${when}T00:00:00Z` : when;
  return day.format(new Date(date));
}

/**
 * A moment as a short date and time in UTC, as in "1 Nov 2026, 10:00".
 *
 * @param when - the moment, as a `Date`, an ISO string or a number of milliseconds
 * @returns the date and time
 */
export function formatTimestamp(when: Date | string | number): string {
  return timestamp.format(new Date(when));
}

const durations = new Intl.DurationFormat(LOCALE, { style: 'narrow' });

/**
 * A length of time in prose, built from its parts.
 * `formatDuration({ hours: 1, minutes: 30 })` is "1h 30m".
 *
 * @param parts - the number of each unit, such as hours or minutes
 * @returns the length of time
 */
export function formatDuration(
  parts: Partial<Record<Intl.DurationFormatUnit, number>>,
): string {
  return durations.format(parts);
}

const languages = new Intl.DisplayNames(LOCALE, { type: 'language' });

/**
 * The name of a language from its code: `languageName('ja')` is "Japanese". A
 * code that is not a language tag, such as "?", comes back unchanged.
 *
 * @param code - the language code
 * @returns the name of the language, or the code when there is no name
 */
export function languageName(code: string): string {
  try {
    return languages.of(code) ?? code;
  } catch {
    return code;
  }
}

const words = new Intl.Segmenter(LOCALE, { granularity: 'word' });
const graphemes = new Intl.Segmenter(LOCALE, { granularity: 'grapheme' });

/**
 * How many characters a person sees in `text`. A family emoji counts as one,
 * where `length` says eight.
 *
 * @param text - the text to count
 * @returns the number of visible characters
 */
export function characterCount(text: string): number {
  return [...graphemes.segment(text)].length;
}

/**
 * Cut `text` to at most `limit` visible characters, ending on a whole word, and
 * add an ellipsis if anything was left off. It counts what a person sees, so an
 * emoji or an accented letter is never cut in half.
 *
 * @param text - the text to cut
 * @param limit - the most visible characters to keep
 * @returns the text, shortened when it was longer than `limit`
 */
export function truncate(text: string, limit: number): string {
  if (characterCount(text) <= limit) {
    return text;
  }
  const { kept } = Array.from(
    words.segment(text),
    ({ segment }) => segment,
  ).reduce(
    (acc, segment) => {
      const used = acc.used + characterCount(segment);
      return acc.full || used > limit
        ? { ...acc, full: true }
        : { kept: acc.kept + segment, used, full: false };
    },
    { kept: '', used: 0, full: false },
  );
  return `${kept.trimEnd()}…`;
}
