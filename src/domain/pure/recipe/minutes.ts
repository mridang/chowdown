/**
 * @packageDocumentation
 *
 * How long a recipe takes, in whole minutes, read from its free-text time
 * metadata ("35 minutes", "1 hour 20 min", "15%minutes", "45").
 */

import { toIsoDuration } from './schema-org';

const PT = /^PT(?:(\d+)H)?(?:(\d+)M)?$/u;

/**
 * Minutes for a time string, or undefined if it holds no time.
 *
 * @param value - The free-text time from the recipe's metadata, such as `1 hour 20 min`.
 * @returns The whole number of minutes, or `undefined`.
 */
export function minutesOf(value: string | undefined): number | undefined {
  if (!value) {
    return undefined;
  }
  const iso = toIsoDuration(value.replaceAll('%', ' '));
  if (!iso) {
    return undefined;
  }
  const parts = PT.exec(iso);
  return Number(parts?.[1] ?? 0) * 60 + Number(parts?.[2] ?? 0);
}
