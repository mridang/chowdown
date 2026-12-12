/**
 * @packageDocumentation
 *
 * Which of the user's recipes the signed-in home puts in each row. These are
 * plain functions over the collection so the choices can be tested without a
 * page: what counts as "easy and quick", and how the "from the shelf" row varies
 * from day to day without ever being random on each load.
 */

import type { CardRecipe } from '@/domain/pure/recipe/card-data';

/** How many recipes a row shows. */
export const ROW_SIZE = 4;

/** A "quick" recipe takes at most this many minutes. */
export const QUICK_MINUTES = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The number of the current day (UTC), to seed the shelf row. */
export function todaySeed(now: number = Date.now()): number {
  return Math.floor(now / DAY_MS);
}

/** A recipe counts as new for this many days after it was added. */
export const NEW_DAYS = 7;

/**
 * Recipes added within the last {@link NEW_DAYS} days, newest first; ones whose
 * date is unknown (or in the future) don't count.
 */
export function recentlyAdded(
  recipes: readonly CardRecipe[],
  now: number = Date.now(),
): readonly CardRecipe[] {
  const since = now - NEW_DAYS * DAY_MS;
  const added = (r: CardRecipe): number =>
    r.added === undefined ? Number.NaN : Date.parse(r.added);
  return recipes
    .filter((r) => added(r) >= since && added(r) <= now)
    .toSorted((a, b) => added(b) - added(a));
}

/** Recipes with a photo first, keeping their order otherwise. */
export function photosFirst(
  recipes: readonly CardRecipe[],
): readonly CardRecipe[] {
  return [
    ...recipes.filter((r) => r.cover),
    ...recipes.filter((r) => !r.cover),
  ];
}

/** Easy recipes that take half an hour or less; ones without a time don't count. */
export function easyAndQuick(
  recipes: readonly CardRecipe[],
): readonly CardRecipe[] {
  return recipes.filter(
    (r) =>
      r.difficulty === 'Easy' &&
      r.minutes !== undefined &&
      r.minutes <= QUICK_MINUTES,
  );
}

/**
 * A few recipes to browse from the whole collection, skipping any already on
 * the page. Which ones changes with `seed` (the day number, say) but is the same
 * for everyone loading the page that day, so it never reshuffles under a reader.
 * Recipes with a photo are preferred, since this row is there to tempt.
 */
export function fromTheShelf(
  recipes: readonly CardRecipe[],
  seed: number,
  skip: ReadonlySet<string> = new Set(),
  size = ROW_SIZE,
): readonly CardRecipe[] {
  const pool = photosFirst(recipes.filter((r) => !skip.has(r.id)));
  const withPhoto = pool.filter((r) => r.cover);
  const from = withPhoto.length >= size ? withPhoto : pool;
  if (from.length <= size) {
    return from;
  }
  // Walk the pool from a seeded start, stepping by a stride that shares no
  // factor with its length so the picks are spread out rather than adjacent.
  const stride = coprimeStride(
    Math.max(2, Math.floor(from.length / size)),
    from.length,
  );
  const start = ((seed % from.length) + from.length) % from.length;
  return Array.from({ length: size }, (_, index) =>
    from.at((start + index * stride) % from.length),
  ).filter((recipe) => recipe !== undefined);
}

/** The greatest common divisor of two whole numbers. */
function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** The first number from `stride` upward that shares no factor with `length`. */
function coprimeStride(stride: number, length: number): number {
  return gcd(stride, length) === 1 ? stride : coprimeStride(stride + 1, length);
}
