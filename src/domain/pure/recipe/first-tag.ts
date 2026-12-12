/**
 * @packageDocumentation
 *
 * The first value of a recipe tag, such as its main cuisine. A tag can list
 * several values, and the first one is the one the pages show. Kept as its own
 * file so the card and filter code can read a tag without importing the rest
 * of the tag logic.
 */

import type { RecipeTags } from '@/domain/pure/recipe/tags';

/**
 * The first value of a tag (the recipe's main cuisine, say), or `undefined`
 * when the recipe has no value for that key.
 *
 * @param tags - The recipe's tags, keyed by facet.
 * @param key - The facet to read, such as `cuisine`.
 * @returns The first value for that key, or `undefined`.
 */
export function firstTag(
  tags: Readonly<RecipeTags>,
  key: string,
): string | undefined {
  return tags[key]?.[0];
}
