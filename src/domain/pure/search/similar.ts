/**
 * @packageDocumentation
 *
 * The "similar recipes" maths: reading stored vectors and lists, ranking
 * recipes by cosine similarity, and keeping each recipe's stored list of its
 * nearest neighbours up to date as recipes are added, changed and removed. It
 * works on plain embedding rows. The search module reads and writes them.
 */

import {
  cosineBetween,
  cosineSimilarity,
  measure,
} from '@/domain/pure/search/embeddings';

/** How many "find similar" recipes are stored and shown per recipe. */
export const SIMILAR_COUNT = 6;

/** One cached embedding, as the `embeddings` table stores it. */
export interface EmbeddingRecord {
  readonly user_id: number;
  readonly drive_file_id: string;
  readonly title: string;
  readonly modified_time: string | null;
  /** The embedding as a JSON array of numbers. */
  readonly vector: string;
  /** The stored nearest recipes as JSON `[{ id, title }]`. */
  readonly similar: string | null;
}

/** A similar recipe, resolved purely from the embedding cache (no Drive). */
export interface SimilarRecipe {
  readonly id: string;
  readonly title: string;
}

/**
 * Read a stored vector back from its JSON text. Anything that is not a list of
 * numbers reads as an empty vector, which is similar to nothing.
 *
 * @param json - The vector as stored.
 * @returns The numbers in the vector, or an empty list.
 */
export function parseVector(json: string): readonly number[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value)
    ? value.filter((x): x is number => typeof x === 'number')
    : [];
}

/**
 * The `n` best-scoring entries, best first, as `{ id, title }`. Sorting is
 * stable, so ties keep the order they came in.
 */
function bestOf(
  scored: readonly (SimilarRecipe & { readonly score: number })[],
  n: number,
): readonly SimilarRecipe[] {
  return scored
    .toSorted((a, b) => b.score - a.score)
    .slice(0, n)
    .map(({ id, title }) => ({ id, title }));
}

/**
 * Rank cached embeddings by cosine similarity to one recipe's own embedding,
 * entirely from D1. There is no Drive and no model call, so the recipe page stays
 * fast. Returns `[]` when the seed recipe has no cached embedding yet. One
 * appears once a search or suggest pass builds the embeddings.
 *
 * @param rows - The cached embedding rows.
 * @param selfId - The Drive id of the seed recipe.
 * @param n - How many similar recipes to return.
 * @returns The most similar recipes, best first.
 */
export function similarFromRows(
  rows: readonly EmbeddingRecord[],
  selfId: string,
  n: number,
): readonly SimilarRecipe[] {
  const self = rows.find((r) => r.drive_file_id === selfId);
  if (!self) {
    return [];
  }
  const selfVector = parseVector(self.vector);
  return bestOf(
    rows
      .values()
      .filter((r) => r.drive_file_id !== selfId)
      .map((r) => ({
        id: r.drive_file_id,
        title: r.title,
        score: cosineSimilarity(selfVector, parseVector(r.vector)),
      }))
      .toArray(),
    n,
  );
}

/** A row prepared for comparing: its vector measured once, plus the list stored with it. */
interface Prepared {
  readonly id: string;
  readonly title: string;
  readonly vector: ReturnType<typeof measure>;
  readonly stored: readonly SimilarRecipe[];
}

/** The `n` entries of `candidates` most similar to `a`, best first. */
function nearestTo(
  a: Prepared,
  candidates: readonly Prepared[],
  n: number,
): readonly SimilarRecipe[] {
  return bestOf(
    candidates
      .values()
      .filter((b) => b.id !== a.id)
      .map((b) => ({
        id: b.id,
        title: b.title,
        score: cosineBetween(a.vector, b.vector),
      }))
      .toArray(),
    n,
  );
}

/** Whether a row's stored list is shorter than it is meant to be, so it was never worked out (or not fully). */
function hasShortList(row: Prepared, rowCount: number, n: number): boolean {
  return row.stored.length < Math.min(n, rowCount - 1);
}

/**
 * Whether a row's stored list can no longer be trusted as "the best `n` of the
 * others" and must be worked out from scratch: the row itself changed, or its
 * list names a recipe that is gone or changed (a changed recipe can no longer
 * rank where it did).
 */
function needsFullRecompute(
  row: Prepared,
  changed: ReadonlySet<string>,
  known: ReadonlySet<string>,
): boolean {
  return (
    changed.has(row.id) ||
    row.stored.some((entry) => !known.has(entry.id) || changed.has(entry.id))
  );
}

/**
 * The similar lists that need to change after the embeddings of `changedIds`
 * were added or changed, as `id -> list` for just the rows that were looked at
 * (the caller writes whichever differ from what is stored). Rows whose stored
 * list is unaffected are left out of the answer.
 *
 * Exact, not approximate: a row that changed, or whose list names a removed
 * or changed recipe, is compared with every other row. Every other row's stored
 * list is still the best `n` of the unchanged rows, so only the changed rows
 * can displace one of its entries, and the new list is the best `n` of its old
 * entries and the changed rows. A row whose list is missing or short has never
 * been worked out (its refresh was lost, or it is new), so it counts as
 * changed too, which keeps the lists healing themselves. Vectors are parsed and
 * measured once. With every id in `changedIds` this is the full all-pairs
 * sweep.
 *
 * @param rows - Every cached embedding row.
 * @param changedIds - The ids whose embeddings were added or changed.
 * @param n - How many similar recipes each list keeps.
 * @returns The new list for each row that needs one.
 */
export function updateSimilarLists(
  rows: readonly EmbeddingRecord[],
  changedIds: readonly string[],
  n: number,
): ReadonlyMap<string, readonly SimilarRecipe[]> {
  const prepared: readonly Prepared[] = rows.map((r) => ({
    id: r.drive_file_id,
    title: r.title,
    vector: measure(parseVector(r.vector)),
    stored: parseSimilar(r.similar),
  }));
  const known = new Set(prepared.map((p) => p.id));
  const changed = new Set(
    [
      changedIds.filter((id) => known.has(id)),
      prepared
        .values()
        .filter((p) => hasShortList(p, prepared.length, n))
        .map((p) => p.id)
        .toArray(),
    ].flat(),
  );
  const changedRows = prepared.filter((p) => changed.has(p.id));
  const byId = new Map(prepared.map((p) => [p.id, p]));
  return new Map(
    prepared.flatMap((row): [string, readonly SimilarRecipe[]][] => {
      if (needsFullRecompute(row, changed, known)) {
        return [[row.id, nearestTo(row, prepared, n)]];
      }
      if (changedRows.length === 0) {
        return [];
      }
      const kept = row.stored.flatMap((entry) => byId.get(entry.id) ?? []);
      return [[row.id, nearestTo(row, [...kept, ...changedRows], n)]];
    }),
  );
}

/**
 * Serialise a similar list for the `embeddings.similar` column.
 *
 * @param list - The similar recipes, best first.
 * @returns The JSON text to store.
 */
export function serializeSimilar(list: readonly SimilarRecipe[]): string {
  return JSON.stringify(list);
}

/** Whether a parsed JSON value looks like a {@link SimilarRecipe}. */
function isSimilarRecipe(value: unknown): value is SimilarRecipe {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return (
    'id' in value &&
    typeof value.id === 'string' &&
    'title' in value &&
    typeof value.title === 'string'
  );
}

/**
 * Read a stored similar list back. Tolerates a missing value or malformed JSON
 * (returns `[]`) so a bad row can never break a recipe page.
 *
 * @param json - The stored list, or `null` when none is stored.
 * @returns The similar recipes in their stored order.
 */
export function parseSimilar(
  json: string | null | undefined,
): readonly SimilarRecipe[] {
  if (!json) {
    return [];
  }
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? value.filter(isSimilarRecipe) : [];
  } catch {
    return [];
  }
}

/**
 * Rank files by cosine similarity to a query vector. Return the top `n` files.
 * Only rows whose file is still in `files` compete, so a stale row for a file
 * that has gone cannot take one of the `n` places.
 *
 * @param rows - The cached embedding rows.
 * @param queryVector - The vector to compare against.
 * @param files - The files that still exist.
 * @param n - How many files to return.
 * @param excludeFileId - A file to leave out, such as the one being searched from.
 * @returns The most similar files, best first.
 */
export function topSimilar<File extends { readonly id: string }>(
  rows: readonly EmbeddingRecord[],
  queryVector: readonly number[],
  files: readonly File[],
  n: number,
  excludeFileId?: string,
): readonly File[] {
  const fileById = new Map(files.map((f) => [f.id, f]));
  return rows
    .filter((r) => r.drive_file_id !== excludeFileId)
    .flatMap((r) => {
      const file = fileById.get(r.drive_file_id);
      return file
        ? [
            {
              file,
              score: cosineSimilarity(queryVector, parseVector(r.vector)),
            },
          ]
        : [];
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, n)
    .map((ranked) => ranked.file);
}
