/**
 * @packageDocumentation
 *
 * Building query strings and addresses with query parameters set, the way
 * `URLSearchParams.set` would.
 */

/** An address split into its base, its query and its fragment. */
const URL_PARTS = /^([^?#]*)(\?[^#]*)?(#.*)?$/u;

/** One `name=value` pair of a query string. */
type Entry = readonly [string, string];

/**
 * The entries with `key` set to `value`. The first existing entry is replaced in
 * place, repeats are dropped, and a new entry goes on the end.
 *
 * @param entries - the entries to change
 * @param key - the parameter name
 * @param value - the new value
 * @returns the changed entries
 */
function setEntry(
  entries: readonly Entry[],
  key: string,
  value: string,
): readonly Entry[] {
  const first = entries.findIndex(([name]) => name === key);
  return first === -1
    ? [...entries, [key, value]]
    : entries.flatMap((entry, at): readonly Entry[] => {
        if (entry[0] !== key) {
          return [entry];
        }
        return at === first ? [[key, value]] : [];
      });
}

/**
 * A query string (`?a=1`, or empty when there is nothing) built from `search`
 * with each of `params` set, the way `URLSearchParams.set` would: an existing
 * parameter keeps its place and loses its repeats, and a new one goes on the end.
 *
 * @param search - the existing query string, with or without its leading `?`
 * @param params - the parameters to set
 * @returns the query string
 */
export function setSearchParams(
  search: string,
  params: Readonly<Record<string, string>>,
): string {
  const entries = Object.entries(params).reduce<readonly Entry[]>(
    (current, [key, value]) => setEntry(current, key, value),
    [...new URLSearchParams(search)],
  );
  const text = new URLSearchParams(
    entries.map(([name, value]) => [name, value]),
  ).toString();
  return text ? `?${text}` : '';
}

/**
 * `uri` with the given query parameters set (see {@link setSearchParams}),
 * keeping its path, any other query it already has, and its fragment. Works
 * for app-scheme addresses such as `app://callback` too.
 *
 * @param uri - the address to change
 * @param params - the parameters to set
 * @returns the changed address
 */
export function withQueryParams(
  uri: string,
  params: Readonly<Record<string, string>>,
): string {
  const url = new URL(uri);
  if (Object.keys(params).length === 0) {
    return url.toString();
  }
  const [, base = '', query = '', hash = ''] = URL_PARTS.exec(url.href) ?? [];
  return `${base}${setSearchParams(query, params)}${hash}`;
}
