/**
 * @packageDocumentation
 *
 * Raw-text helpers for the `.cook` files that chowdown writes to Drive. They
 * work on the string alone and never round-trip through the Cooklang parser,
 * because parsing and writing again would silently drop comments, metadata
 * order and anything else the parser does not model. That would destroy the
 * data these features add, such as the captured prompt and the cooking log.
 * So every change here is additive text editing on the source the user owns.
 *
 * Two product concepts live here.
 *
 *   - Uncurated stubs. When the MCP `capture_idea` tool records a wish, such as
 *     "I should figure out how to make paneer ki sabji", it creates a stub
 *     `.cook` file. The stub's filename carries an `[uncurated]` marker, with
 *     a flat structure and no special folder, and its body keeps the original
 *     prompt verbatim. The app reads the marker to group these on an
 *     "Uncurated" shelf.
 *
 *   - Cooking logs. When the MCP `log_cooking` tool records a real cook, such
 *     as "made bolognese today, used 500 g pork and 1 L milk, turned out great",
 *     it appends a dated line that the Cooklang parser reads as a comment. The
 *     recipe gathers the user's real-world notes over time and its method stays
 *     the same.
 */

import { compareText } from '@/domain/pure/format';

const LINE_BREAK_2 = /\r?\n/u;
const WWW = /^www\./u;
const SOURCE = /^>>\s*source:\s*(\S+)/imu;
const COOK = /\.cook$/iu;
const START_DOT_PLUS = /^\.+/u;

/**
 * Filename marker that flags an uncurated stub. It is a bracketed suffix before
 * the extension, so the name reads naturally in Drive ("paneer ki sabji
 * [uncurated].cook") and is easy to detect and strip.
 */
export const UNCURATED_MARKER = '[uncurated]';

/** ISO calendar date (YYYY-MM-DD) in UTC for the given instant (default: now). */
function isoDate(when: Date = new Date()): string {
  return when.toISOString().slice(0, 10);
}

/**
 * Normalise a free-text dish name into something safe for a Drive filename:
 * collapse whitespace and strip characters that are awkward in file names.
 * Drive itself allows most characters, but `/` is path-significant and leading
 * dots hide files, so we remove those and tidy the rest.
 */
export function sanitiseName(name: string): string {
  return name
    .replaceAll(/[/\\]+/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .replace(START_DOT_PLUS, '')
    .trim();
}

/**
 * Build the filename for an uncurated stub, such as `paneer ki sabji [uncurated].cook`.
 * An empty name becomes `untitled`, so the file always has a name.
 * @param name - The dish name, as the user or the model gave it.
 */
export function uncuratedFilename(name: string): string {
  const clean = sanitiseName(name) || 'untitled';
  return `${clean} ${UNCURATED_MARKER}.cook`;
}

/**
 * Whether a filename marks an uncurated stub. The check ignores case and does
 * not need the `.cook` extension.
 * @param filename - The file name, with or without its extension.
 */
export function isUncurated(filename: string): boolean {
  return filename.toLowerCase().includes(UNCURATED_MARKER);
}

/** Matches the uncurated marker anywhere in a name, ignoring case. */
const UNCURATED_PATTERN = /\[uncurated\]/iu;

/**
 * Human-facing recipe name from a filename: drop the `.cook` extension and the
 * uncurated marker, then tidy whitespace. `pancakes.cook` becomes `pancakes`,
 * and `paneer ki sabji [uncurated].cook` becomes `paneer ki sabji`.
 */
export function recipeDisplayName(filename: string): string {
  return filename
    .replace(COOK, '')
    .replace(UNCURATED_PATTERN, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

/** Turn an arbitrary string into Cooklang comment lines (`-- ...` per line). */
function asComment(text: string): string {
  return text
    .split(LINE_BREAK_2)
    .map((line) => `-- ${line}`.trimEnd())
    .join('\n');
}

/**
 * Build the body of an uncurated stub. The original prompt is kept verbatim as
 * a comment, so nothing the user said is lost. A draft method, such as a recipe
 * the calling assistant generated, becomes the method when one is given.
 * Otherwise a short placeholder stands in until the user curates the recipe.
 * @param input - The dish name, the prompt, an optional draft method, and the
 * date to record. The date defaults to now.
 */
export function buildStubSource(
  input: Readonly<{
    name: string;
    prompt: string;
    draft?: string;
    when?: Date;
  }>,
): string {
  const title = sanitiseName(input.name) || 'Untitled';
  const lines = [
    `>> title: ${title}`,
    `>> status: uncurated`,
    `>> created: ${isoDate(input.when)}`,
    '',
    '-- Captured idea — original request preserved verbatim:',
    asComment(input.prompt),
    '',
    input.draft?.trim()
      ? input.draft.trim()
      : '-- No method yet. Curate this recipe to fill it in.',
  ];
  return `${lines.join('\n')}\n`;
}

/** The characters that end a line. They are the ones a `.` in a pattern will not cross. */
const LINE_BREAK = /[\n\r\u2028\u2029]/u;

/**
 * Read a `>> key: value` line: the text between `>>` and the first colon, and
 * the value after it (undefined when the value holds a line break, which the
 * old `(.*)$` read refused). Undefined when the line is not a metadata line.
 */
function metadataParts(
  line: string,
): { readonly key: string; readonly value: string | undefined } | undefined {
  if (!line.startsWith('>>')) {
    return undefined;
  }
  const colon = line.indexOf(':', 2);
  if (colon <= 2) {
    return undefined;
  }
  const value = line.slice(colon + 1).trimStart();
  return {
    key: line.slice(2, colon),
    value: LINE_BREAK.test(value) ? undefined : value,
  };
}

/** `path` without any run of `/` at its end. */
function withoutTrailingSlashes(path: string): string {
  return path.endsWith('/') ? withoutTrailingSlashes(path.slice(0, -1)) : path;
}

/** Every run of whitespace that holds a line break becomes one space. */
function flattenLineBreaks(text: string): string {
  return text.replaceAll(/\s+/gu, (run) => (run.includes('\n') ? ' ' : run));
}

/**
 * Insert or update `>> key: value` metadata lines, without touching the rest of
 * the file. An existing line for a key (case-insensitive) is rewritten in place.
 * The first such line is the one rewritten, and any later repeats are dropped,
 * so a stale duplicate cannot hide the value just set. New keys are inserted
 * just after the last metadata line at the top of the file, so the metadata
 * block stays together and the method below is untouched. Like the rest of this
 * module, it is text editing that never round-trips through the parser, so
 * comments, ordering and the cooking log all survive.
 * @param source - The `.cook` source.
 * @param pairs - `[key, value]` metadata to set, one line each.
 */
export function upsertMetadata(
  source: string,
  pairs: readonly (readonly [string, string])[],
): string {
  const lines = source.split(LINE_BREAK_2);
  const byLowerKey = new Map(
    pairs.map(([k, v]) => [k.trim().toLowerCase(), { k: k.trim(), v }]),
  );

  const keyOfLine = lines.map((line) => {
    const parts = metadataParts(line);
    const key =
      parts?.value === undefined ? undefined : parts.key.trim().toLowerCase();
    return key !== undefined && byLowerKey.has(key) ? key : undefined;
  });
  // Reversed, because a Map keeps the last value set for a key.
  const firstLineOfKey = new Map(
    keyOfLine
      .flatMap((key, index) =>
        key === undefined ? [] : [[key, index] as const],
      )
      .toReversed(),
  );

  const rewritten = lines.flatMap((line, index) => {
    const key = keyOfLine[index];
    const entry = key === undefined ? undefined : byLowerKey.get(key);
    if (!entry || key === undefined) {
      return [line];
    }
    return firstLineOfKey.get(key) === index
      ? [`>> ${entry.k}: ${entry.v}`]
      : [];
  });

  const toInsert = pairs
    .values()
    .filter(([k]) => !firstLineOfKey.has(k.trim().toLowerCase()))
    .map(([k, v]) => `>> ${k.trim()}: ${v}`)
    .toArray();
  const out = (
    toInsert.length > 0
      ? rewritten.toSpliced(lastMetadataLine(rewritten) + 1, 0, ...toInsert)
      : rewritten
  ).join('\n');
  return out.endsWith('\n') ? out : `${out}\n`;
}

/**
 * The index of the last `>>` metadata line in the block at the top of the file
 * (blank lines allowed between them), or -1 if the file does not start with
 * one. The block ends at the first line that is neither metadata nor blank.
 */
function lastMetadataLine(lines: readonly string[]): number {
  const blockEnd = lines.findIndex(
    (line) => !line.startsWith('>>') && line.trim() !== '',
  );
  const block = blockEnd === -1 ? lines : lines.slice(0, blockEnd);
  return block.findLastIndex((line) => line.startsWith('>>'));
}

/**
 * Remove every `>> key: …` metadata line for `key` (case-insensitive), leaving
 * the rest of the file untouched. It does nothing if the key is not present.
 */
export function removeMetadata(source: string, key: string): string {
  const target = key.trim().toLowerCase();
  return source
    .split(LINE_BREAK_2)
    .filter((line) => {
      const lineKey = metadataParts(line)?.key;
      return lineKey?.trim().toLowerCase() !== target;
    })
    .join('\n');
}

/** Metadata values that mean there is no value, such as the placeholder a model writes when it does not know. */
const EMPTY_VALUE =
  /^(unknown|n\/a|na|none|null|undefined|-+|tbd|not specified)?$/iu;

/**
 * Drop `>> key: value` metadata lines whose value is blank or a placeholder
 * like "unknown". The conversion model sometimes emits `>> servings: ` or
 * `>> time: unknown` for things the page never said. Those would show up as
 * junk on the recipe card, so remove them. Only the metadata lines are touched.
 */
export function removeEmptyMetadata(source: string): string {
  return source
    .split(LINE_BREAK_2)
    .filter((line) => {
      const value = metadataParts(line)?.value;
      return value === undefined || !EMPTY_VALUE.test(value.trim());
    })
    .join('\n');
}

/**
 * The `>> source:` URL recorded in a recipe's source, if any. Imports write the
 * page they came from here, which is how we recognise a link we already have.
 */
export function sourceUrlOf(source: string): string | undefined {
  return SOURCE.exec(source)?.[1];
}

/**
 * The site a web address belongs to: its lower-case host without `www.`.
 * Returns undefined for anything that is not an http(s) address, so a stray
 * `>> source: my gran` never becomes a "site".
 */
export function domainOf(url: string): string | undefined {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return undefined;
    }
    return u.hostname.toLowerCase().replace(WWW, '') || undefined;
  } catch {
    return undefined;
  }
}

/** The site a recipe's `>> source:` points at, if it has one. */
export function sourceDomainOf(source: string): string | undefined {
  const url = sourceUrlOf(source);
  return url ? domainOf(url) : undefined;
}

/** Query parameters that only track where a click came from, never which page. */
const TRACKING_PARAM =
  /^(utm\w*|fbclid|gclid|mc_\w+|ref|ref_src|igshid|si|feature|spm|cid)$/iu;

/**
 * Normalise a URL for comparison, to answer whether two links point to the same
 * page. The result has a lower-case host without `www.`, no fragment, no
 * trailing slash and no tracking parameters. Parameters that identify the page
 * are kept, because `watch?v=abc` and `watch?v=xyz` are different videos. The
 * kept parameters are sorted, so their order does not matter. The trimmed input
 * comes back unchanged when it is not a parseable URL.
 * @param url - The link to normalise.
 */
export function normalizeSourceUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(WWW, '');
    const kept = [...u.searchParams.entries()]
      .filter(([key]) => !TRACKING_PARAM.test(key))
      .toSorted(([a], [b]) => compareText(a, b));
    const pairs = kept.map(([k, v]) => `${k}=${v}`).join('&');
    const query = kept.length > 0 ? `?${pairs}` : '';
    return `${host}${withoutTrailingSlashes(u.pathname)}${query}`;
  } catch {
    return url.trim();
  }
}

/**
 * A personal annotation attached to a recipe. Notes are additive and never
 * touch the original method. They are stored as Cooklang comment lines, so the
 * recipe the user imported stays verbatim, while their own amendments (such as
 * "use 3 avocados" or "marinate overnight") collect alongside it.
 *
 *   - `scope: 'ingredient'` is shown next to the matching ingredient, and `key`
 *     is the ingredient name.
 *   - `scope: 'step'` is shown next to a step, and `key` is the 1-based step
 *     number.
 *   - `scope: 'general'` is a free note shown in a Notes section.
 */
export interface Note {
  /** Which part of the recipe the note belongs to. */
  readonly scope: 'general' | 'ingredient' | 'step';
  /** The ingredient name or step number. It is empty for a general note. */
  readonly key: string;
  /** The note itself, as one line of plain text. */
  readonly text: string;
}

/** Matches a note comment: `-- [note]`, `-- [note ingredient:x]`, `-- [note step:2]`. */
const NOTE_LINE = /^-- \[note(?:\s+(ingredient|step):([^\]]+))?\]([\s\S]*)$/u;

/**
 * Append a personal note to a recipe's source, non-destructively. The text is
 * flattened to one line (so it stays a valid Cooklang comment) and a trailing
 * newline is ensured. The original method is never modified.
 */
export function appendNote(source: string, note: Readonly<Note>): string {
  const base = source.endsWith('\n') ? source : `${source}\n`;
  return `${base}${noteLine(note)}\n`;
}

/**
 * Extract all personal notes from a recipe's source, in file order. A note is
 * one line. A line separator inside its text, such as U+2028, rejects the note.
 * @param source - The `.cook` source.
 */
export function extractNotes(source: string): readonly Note[] {
  return source.split(LINE_BREAK_2).flatMap((line): readonly Note[] => {
    const m = NOTE_LINE.exec(line);
    const text = (m?.[3] ?? '').trimStart();
    if (!m || LINE_BREAK.test(text)) {
      return [];
    }
    const scope = m[1] === 'ingredient' || m[1] === 'step' ? m[1] : 'general';
    return [{ scope, key: (m[2] ?? '').trim(), text: text.trim() }];
  });
}

/**
 * A note's ingredient key as it can be written: one line, with no `]`, since it
 * sits inside `[...]`. It can come out empty, when the key is made of brackets
 * only, and an empty key cannot be written at all.
 */
export function flatNoteKey(key: string): string {
  return key.replaceAll(/[\]\s]+/gu, ' ').trim();
}

/**
 * The text of one note as a comment line, in the format {@link appendNote}
 * writes. The key is cleaned first, because a `]` or a line break in it would
 * end the marker early or start a line of its own.
 * @param note - The note to write.
 */
function noteLine(note: Readonly<Note>): string {
  const flat = flattenLineBreaks(note.text).trim();
  const key = flatNoteKey(note.key);
  const target = note.scope === 'general' ? '' : ` ${note.scope}:${key}`;
  return `-- [note${target}] ${flat}`;
}

/**
 * Replace the `index`-th note (0-based, in file order) with a new one. Returns
 * undefined if there is no such note. Everything else in the file is untouched.
 */
export function replaceNote(
  source: string,
  index: number,
  note: Readonly<Note>,
): string | undefined {
  const lines = source.split(LINE_BREAK_2);
  const at = noteLineIndex(lines, index);
  return at === undefined
    ? undefined
    : lines.with(at, noteLine(note)).join('\n');
}

/**
 * Remove the `index`-th note (0-based, in file order). Returns undefined if
 * there is no such note. Everything else in the file is untouched.
 */
export function removeNote(source: string, index: number): string | undefined {
  const lines = source.split(LINE_BREAK_2);
  const at = noteLineIndex(lines, index);
  return at === undefined ? undefined : lines.toSpliced(at, 1).join('\n');
}

/**
 * Which line holds the `index`-th note (0-based, in file order), or undefined
 * when there are fewer notes than that or `index` is negative.
 */
function noteLineIndex(
  lines: readonly string[],
  index: number,
): number | undefined {
  const noteLines = lines.flatMap((line, position) =>
    NOTE_LINE.test(line) ? [position] : [],
  );
  return index >= 0 ? noteLines[index] : undefined;
}

/** A single dated cooking-log entry parsed back out of a `.cook` file. */
export interface CookingLogEntry {
  /** The day of the cook, as an ISO date in UTC (`YYYY-MM-DD`). */
  readonly date: string;
  /** What the user recorded about the cook, as one line of text. */
  readonly note: string;
}

/** Matches a cooking-log comment line: `-- [cook YYYY-MM-DD] note`. */
const LOG_LINE = /^-- \[cook (\d{4}-\d{2}-\d{2})\] (.*)$/u;

/**
 * Append a dated cooking-log entry to a recipe's source, non-destructively.
 * The note is flattened to a single line (newlines → spaces) so it stays a
 * valid one-line Cooklang comment, and a trailing newline is ensured so the
 * entry never fuses onto the last line of the method.
 */
export function appendCookingLog(
  source: string,
  note: string,
  when: Date = new Date(),
): string {
  const flat = flattenLineBreaks(note).trim();
  const base = source.endsWith('\n') ? source : `${source}\n`;
  return `${base}-- [cook ${isoDate(when)}] ${flat}\n`;
}

/** Extract all cooking-log entries from a recipe's source, in file order. */
export function extractCookingLogs(source: string): readonly CookingLogEntry[] {
  return source
    .split(LINE_BREAK_2)
    .flatMap((line): readonly CookingLogEntry[] => {
      const match = LOG_LINE.exec(line);
      return match ? [{ date: match[1] ?? '', note: match[2] ?? '' }] : [];
    });
}
