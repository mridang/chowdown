/**
 * @packageDocumentation
 *
 * A saved recipe boiled down to what the pages show on a card, in a filter or
 * in a list: title, photo, source site, time, and the tags that matter. Built
 * from a cached row, so the recipe grid, the home page, the "you might also
 * like" row and the landing page all read recipes the same way.
 */

import {
  domainOf,
  isUncurated,
  parseRecipe,
  recipeDisplayName,
  sourceUrlOf,
} from '@/domain/pure/cooklang';
import { extractMedia } from '@/domain/pure/recipe/media';
import { minutesOf } from '@/domain/pure/recipe/minutes';
import { rowTags } from '@/domain/pure/recipe/tags';
import { cleanTitle, levelOf, toneFor } from '@/domain/pure/recipe/card-style';
import type { DifficultyLevel, Tone } from '@/domain/pure/recipe/card-style';

/** One recipe as the pages show it. Missing facts are empty, never invented. */
export interface CardRecipe {
  readonly id: string;
  readonly title: string;
  /** The site it was saved from, e.g. `seriouseats.com`. Empty if typed in. */
  readonly site: string;
  /** Total time, when the recipe says. */
  readonly minutes?: number;
  readonly servings?: number;
  readonly difficulty?: DifficultyLevel;
  readonly cuisine: string;
  readonly protein: string;
  readonly category: string;
  /** Dietary needs such as Gluten-free. */
  readonly diet: readonly string[];
  /** Vegan, vegetarian, pescatarian or non-vegetarian, worked out from the ingredients. */
  readonly dietType?: string;
  readonly method: readonly string[];
  readonly keywords: readonly string[];
  readonly favourite: boolean;
  /** When it was added to the collection, as an ISO time. Absent when not known. */
  readonly added?: string;
  /** A stub the assistant or user jotted down but never curated (shown as an "idea"). */
  readonly uncurated?: boolean;
  readonly tone: Tone;
  /** A cover photo address. Without one the card shows a colour tile. */
  readonly cover?: string;
  /** The recipe's Cooklang source, for pages that show it. */
  readonly cooklang?: string;
}

/**
 * A cached row as a card, with the heart state the caller already knows.
 *
 * @param row - The cached recipe row: its Drive id, name, Cooklang source and optional tags and open time.
 * @param favourite - Whether the user has hearted the recipe.
 * @param options - `withSource` keeps the Cooklang source on the card, for pages that show it.
 * @returns The card view of the recipe.
 */
export function toCardRecipe(
  row: Readonly<{
    drive_file_id: string;
    name: string;
    source: string;
    tags?: string | null;
    first_opened_at?: string | null;
  }>,
  favourite: boolean,
  options: Readonly<{ withSource?: boolean }> = {},
): CardRecipe {
  const parsed = parseRecipe(row.source, row.name);
  const tags = rowTags({ source: row.source, name: row.name }, parsed);
  const meta = (key: string) =>
    parsed.metadata.find(([k]) => k.toLowerCase() === key)?.[1];
  const servings = Number.parseInt(meta('servings') ?? '', 10);
  const url = sourceUrlOf(row.source);
  return {
    id: row.drive_file_id,
    title: cleanTitle(recipeDisplayName(parsed.title || row.name)),
    site: (url && domainOf(url)) || '',
    minutes: minutesOf(meta('time')),
    servings: Number.isFinite(servings) && servings > 0 ? servings : undefined,
    difficulty: levelOf(tags['difficulty']?.[0]),
    cuisine: tags['cuisine']?.[0] ?? '',
    protein: tags['protein']?.[0] ?? '',
    category: tags['category']?.[0] ?? '',
    diet: tags['diet'] ?? [],
    dietType: tags['diet_type']?.[0],
    method: tags['method'] ?? [],
    keywords: tags['keywords'] ?? [],
    favourite,
    ...(row.first_opened_at ? { added: row.first_opened_at } : {}),
    ...(isUncurated(row.name) ? { uncurated: true } : {}),
    tone: toneFor(row.drive_file_id),
    cover: extractMedia(parsed).cover,
    ...(options.withSource ? { cooklang: row.source } : {}),
  };
}
