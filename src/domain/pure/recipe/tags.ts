/**
 * @packageDocumentation
 *
 * A recipe's curated tags: the taxonomy facets written in its metadata,
 * canonicalised to the vocabulary, with the eating style worked out from the
 * ingredients. Everything that shows, filters or counts tags reads them
 * through here, so the vocabulary and the rules are always current.
 */

import { parseRecipe } from '@/domain/pure/cooklang';
import { classifyDietType } from '@/domain/pure/recipe/diet-type';
import { canonicalValue, facet } from '@/domain/pure/recipe/taxonomy';
import type { ParsedRecipe } from '@/domain/pure/cooklang';

/** A recipe's tags as `{ facetKey: canonicalValue[] }`. */
export type RecipeTags = Readonly<Record<string, readonly string[]>>;

/**
 * The `[facetKey, canonicalValue]` pairs written in a recipe's metadata, in
 * the order they appear. Unknown and derived facets and out-of-vocabulary
 * values are left out. A multi-valued line is split on commas.
 */
function facetPairs(
  metadata: ParsedRecipe['metadata'],
): readonly (readonly [string, string])[] {
  return metadata.flatMap(([key, value]) => {
    const f = facet(key.trim().toLowerCase());
    if (!f || f.derived) {
      return [];
    }
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .flatMap((part) => {
        const canon = canonicalValue(f.key, part);
        return canon ? [[f.key, canon] as const] : [];
      });
  });
}

/**
 * Pull the curated facet tags out of a parsed recipe's metadata, canonicalised
 * to the vocabulary. Multi-valued facets are comma-split. Unknown facet keys
 * and out-of-vocabulary values are dropped.
 *
 * @param recipe - The parsed recipe.
 * @returns The tags, plus `diet_type` when the ingredients allow one.
 */
export function extractFacetTags(recipe: Readonly<ParsedRecipe>): RecipeTags {
  const byFacet = Object.groupBy(facetPairs(recipe.metadata), ([key]) => key);
  const written: RecipeTags = Object.fromEntries(
    Object.entries(byFacet).map(([key, pairs]) => [
      key,
      [...new Set((pairs ?? []).map(([, value]) => value))],
    ]),
  );
  const diet = classifyDietType(
    recipe.ingredients.map((index) => index.name),
    written['protein'] ?? [],
  );
  return diet ? { ...written, diet_type: [diet] } : written;
}

/**
 * A cached recipe row's tags, as they are read today: worked out from its
 * source, exactly as indexing does, so the vocabulary and the eating-style
 * rules are always current and a corrupt or out-of-date `tags` column cannot
 * leak through. The stored column is only a cache for the sync. Always use this
 * rather than parsing `row.tags`. Pass the already-parsed recipe when you have
 * it, to save a second parse.
 *
 * @param row - The cached row's source and name.
 * @param parsed - The recipe, when the caller has already parsed it.
 * @returns The recipe's tags.
 */
export function rowTags(
  row: Readonly<{ source: string; name: string }>,
  parsed?: Readonly<ParsedRecipe>,
): RecipeTags {
  return extractFacetTags(parsed ?? parseRecipe(row.source, row.name));
}

/** Whether a parsed JSON value is a `{ facetKey: string[] }` object. */
function isRecipeTags(value: unknown): value is RecipeTags {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (list) =>
        Array.isArray(list) && list.every((item) => typeof item === 'string'),
    )
  );
}

/**
 * Safely parse a stored tags JSON string back into {@link RecipeTags}.
 *
 * @param json - The stored JSON text, or `null` when nothing is stored.
 * @returns The tags, or `null` when the text is missing or malformed.
 */
export function parseStoredTags(json: string | null): RecipeTags | null {
  if (!json) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(json);
    return isRecipeTags(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
