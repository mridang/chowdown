/**
 * @packageDocumentation
 *
 * The favourite marker stored *inside* a recipe's `.cook` file, as the metadata
 * line `>> favourite: true`. The favourites table in D1 is what the UI reads, so
 * hearting is instant. This marker mirrors it into the file so the favourite
 * travels with the recipe in Drive and is visible to anything that reads the
 * file (other apps, a future import, an assistant).
 */

import { removeMetadata, upsertMetadata } from '@/domain/pure/cooklang';

const TRUE_YES = /^(true|yes|1)$/iu;

/** The metadata key carrying the favourite marker. */
export const FAVOURITE_KEY = 'favourite';

/**
 * Whether a recipe's source carries the favourite marker.
 *
 * @param source - The recipe's Cooklang source.
 * @returns `true` when the marker is set to a true value such as `yes` or `1`.
 */
export function hasFavouriteTag(source: string): boolean {
  const m = new RegExp(String.raw`^>>\s*${FAVOURITE_KEY}:\s*(.*)$`, 'imu').exec(
    source,
  );
  return m !== null && TRUE_YES.test((m[1] ?? '').trim());
}

/**
 * Return the source with the favourite marker set or removed. Idempotent, and
 * touches only that one metadata line. The method, notes and cooking log are
 * left exactly as they were.
 *
 * @param source - The recipe's Cooklang source.
 * @param on - `true` to set the marker, `false` to remove it.
 * @returns The updated source.
 */
export function withFavouriteTag(source: string, on: boolean): string {
  const change = on
    ? () => upsertMetadata(source, [[FAVOURITE_KEY, 'true']])
    : () => removeMetadata(source, FAVOURITE_KEY);
  return change();
}
