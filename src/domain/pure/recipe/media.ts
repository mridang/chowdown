/**
 * @packageDocumentation
 *
 * Read a recipe's media (images, video) out of its metadata. Imports capture
 * `>> images: url, url, …` and `>> video: url` (see import-schema-org), and
 * this turns those back into a structured gallery the recipe page renders: the
 * first image is treated as the cover, the rest as additional shots. Copies of
 * one photo at different sizes count as one image, the biggest copy (see
 * image-renditions.ts), whether the list was saved before or after that rule.
 *
 * Pure and URL-validating. Anything that is not an http(s) URL is dropped, so a
 * malformed metadata value can never inject a bad `src`.
 */

import { upsertMetadata } from '@/domain/pure/cooklang';
import { bestRenditions } from './image-renditions';
import type { ParsedRecipe } from '@/domain/pure/cooklang';

const UNDEFINED_NULL_NAN = /^(undefined|null|nan|false)$/iu;
const WHITESPACE_RUN = /\s+/u;

/** A recipe's media for display. */
export interface RecipeMedia {
  /** The cover image (first image), if any. */
  readonly cover?: string;
  /** Additional images beyond the cover. */
  readonly rest: readonly string[];
  /** A video URL, if any. */
  readonly video?: string;
}

/** True for a well-formed http(s) URL. */
function isHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Read a single metadata value by key (case-insensitive). */
function meta(recipe: Readonly<ParsedRecipe>, key: string): string | undefined {
  return recipe.metadata.find(([k]) => k.toLowerCase() === key)?.[1];
}

/** Metadata keys whose values are media URLs (hidden from the meta text row). */
export const MEDIA_META_KEYS: ReadonlySet<string> = new Set([
  'images',
  'video',
]);

/**
 * Extract the gallery media from a parsed recipe's metadata.
 *
 * @param recipe - The parsed recipe.
 * @returns The cover, the other images and the video, if the recipe has them.
 */
export function extractMedia(recipe: Readonly<ParsedRecipe>): RecipeMedia {
  const images = bestRenditions(
    (meta(recipe, 'images') ?? '')
      .split(WHITESPACE_RUN)
      .map((s) => s.trim())
      .filter((s) => isHttpUrl(s)),
  );
  const videoRaw = meta(recipe, 'video')?.trim();
  const video = videoRaw && isHttpUrl(videoRaw) ? videoRaw : undefined;
  return {
    cover: images[0],
    rest: images.slice(1),
    video,
  };
}

/**
 * Normalise one image URL, or return `undefined` if it is not usable. Must be
 * http(s). Spaces and other unsafe characters are percent-encoded (the list is
 * stored space-separated, so a raw space would split one URL into two). And a
 * URL whose last path segment is a placeholder like `undefined` is rejected.
 * A buggy scraper produces such placeholders when a page has no image.
 *
 * @param raw - The address as it was found.
 * @returns The normalised address, or `undefined` when it cannot be used.
 */
export function normalizeImageUrl(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !isHttpUrl(trimmed)) {
    return undefined;
  }
  const url = new URL(trimmed);
  const last = url.pathname.split('/').findLast(Boolean) ?? '';
  if (UNDEFINED_NULL_NAN.test(last)) {
    return undefined;
  }
  return url.href;
}

/**
 * Keep only the usable, distinct image URLs from a list, normalised and in
 * order, with the copies of one photo reduced to the biggest. Anything else
 * (relative paths, `javascript:` URIs, placeholders) is dropped.
 *
 * @param urls - The addresses to check.
 * @returns The usable addresses, one per photo.
 */
export function validImageUrls(urls: readonly string[]): readonly string[] {
  const usable = urls.flatMap((raw) => {
    const url = normalizeImageUrl(raw);
    return url ? [url] : [];
  });
  return bestRenditions([...new Set(usable)]);
}

/**
 * Set a recipe's `>> images:` metadata (space-separated, first is the cover),
 * replacing any existing value. Returns the source unchanged when none of the
 * given URLs are valid, so a bad call can never blank out an existing cover.
 *
 * @param source - The recipe's Cooklang source.
 * @param urls - The image addresses, cover first.
 * @returns The updated source.
 */
export function withImages(source: string, urls: readonly string[]): string {
  const valid = validImageUrls(urls);
  return valid.length === 0
    ? source
    : upsertMetadata(source, [['images', valid.join(' ')]]);
}

/**
 * Every photo a recipe lists, cover first, as the address the recipe stores
 * (what the pages ask the image proxy for). Empty when it lists none. This is
 * what the `recipe_images` table holds for the recipe.
 *
 * @param recipe - The parsed recipe.
 * @returns The cover address first, then the rest.
 */
export function recipeImageUrls(
  recipe: Readonly<ParsedRecipe>,
): readonly string[] {
  const media = extractMedia(recipe);
  return media.cover ? [media.cover, ...media.rest] : [];
}
