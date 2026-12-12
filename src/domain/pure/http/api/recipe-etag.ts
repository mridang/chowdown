/**
 * @packageDocumentation
 *
 * The recipe-specific side of entity tags. The generic HTTP machinery lives in
 * `@/domain/pure/http/api`, which matches an `If-Match` or `If-None-Match` header
 * against a content tag. This module adds the one thing particular to recipes. A
 * recipe can be sent in more than one representation (JSON, Cooklang text, schema.org
 * JSON-LD), and each needs a distinct tag, so that a cache never mistakes one for
 * another. An `If-Match` precondition is about the recipe's content, though, not the
 * representation the client holds. A conditional write therefore matches any
 * representation tag against the base content tag. {@link ifMatchSatisfiedForRecipe}
 * normalizes the representation tags in the header back to their base before it calls
 * the generic matcher.
 */

import { ifMatchSatisfied } from '@/domain/pure/http/api';

/** The ways one recipe can be sent: JSON, Cooklang text, or schema.org JSON-LD. */
export type RecipeRepresentation = 'json' | 'cooklang' | 'ld';

/**
 * The tag for one representation of a recipe. Different representations are different
 * entities, so each needs its own tag. JSON keeps the base tag, and the others add a
 * suffix before the closing quote.
 *
 * @param base - the base content tag, quoted
 * @param kind - the representation
 * @returns the tag for that representation
 */
export function representationTag(
  base: string,
  kind: RecipeRepresentation,
): string {
  return kind === 'json' ? base : `${base.slice(0, -1)}-${kind}"`;
}

/**
 * Strip any representation suffix off every tag in a header, leaving base tags.
 *
 * @param header - the header value
 * @returns the header with base tags only
 */
function toBaseTags(header: string): string {
  return header.replaceAll(/-(cooklang|ld)"/gu, '"');
}

/**
 * Whether an `If-Match` header allows a write against the recipe's base content tag.
 * An `If-Match` is about content, so a tag for any representation of this recipe, such
 * as `"abc-cooklang"` or `"abc-ld"`, matches the base tag `"abc"`. The suffixes are
 * stripped before the generic matcher runs. An absent header allows the write.
 *
 * @param header - the header value, or null when the header is absent
 * @param base - the recipe's base content tag
 * @returns true when the write can go ahead
 */
export function ifMatchSatisfiedForRecipe(
  header: string | null,
  base: string,
): boolean {
  return ifMatchSatisfied(header === null ? null : toBaseTags(header), base);
}
