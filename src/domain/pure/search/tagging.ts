/**
 * @packageDocumentation
 *
 * Auto-tagging: ask Workers AI to classify a recipe against the curated
 * {@link ./taxonomy}, then validate its answer so only vocabulary values
 * survive. The model proposes, and the taxonomy disposes. Nothing the model
 * invents for a closed facet is kept, so the tag set cannot drift.
 *
 * The result is a list of `[key, value]` pairs ready to write into the `.cook`
 * file as `>> key: value` metadata (via `upsertMetadata`), which is exactly the
 * shape the recipe page and facet filter read back.
 */

import { isObject } from '@/domain/pure/util/json';
import { parseRecipe, upsertMetadata } from '@/domain/pure/cooklang';
import { buildEmbeddingText } from '@/domain/pure/search/embeddings';
import { FACETS, validateTags } from '@/domain/pure/recipe/taxonomy';
import type { ParsedRecipe } from '@/domain/pure/cooklang';

/** The model used for tagging. It is the same fast instruct model as conversion. */
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

/** Build the system prompt describing the closed vocabulary, once per call. */
function systemPrompt(): string {
  const lines = FACETS.filter((f) => !f.derived).map((f) => {
    if (f.values === null) {
      return `- ${f.key}: up to 5 short free-form keywords (lowercase).`;
    }
    const card = f.multi ? 'choose all that apply' : 'choose exactly one';
    return `- ${f.key} (${card}): ${f.values.join(', ')}.`;
  });
  return [
    'You tag recipes for a recipe app. Classify the recipe into these facets,',
    'using ONLY the listed values (except keywords, which are free-form).',
    'Omit a facet entirely if you are unsure — do not guess.',
    '',
    ...lines,
    '',
    'Respond with ONLY a JSON object mapping facet name to value (string) or',
    'values (array of strings). No prose, no markdown, no code fences.',
  ].join('\n');
}

/** Pull the first JSON object out of a model response, tolerating stray text. */
function extractJson(text: string): Readonly<Record<string, unknown>> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return isObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** A tag as `[facetKey, value]`, ready to write as `>> key: value`. */
export type TagPair = readonly [string, string];

/**
 * Suggest taxonomy tags for a recipe. Returns validated `[key, value]` pairs
 * (closed-facet values guaranteed to be in the vocabulary). Returns `[]` when
 * the model gives nothing usable, so a tagging pass can never corrupt a recipe.
 *
 * @param recipe - The parsed recipe to tag.
 * @param env - Worker env, for the AI binding.
 * @returns The validated tag pairs.
 */
export async function suggestTags(
  recipe: Readonly<ParsedRecipe>,
  env: CloudflareEnv,
): Promise<readonly TagPair[]> {
  const result: unknown = await env.AI.run(MODEL, {
    messages: [
      { role: 'system', content: systemPrompt() },
      {
        role: 'user',
        content: `Tag this recipe:\n\n${buildEmbeddingText(recipe)}`,
      },
    ],
  });

  const raw = isObject(result) ? result['response'] : undefined;
  const text = typeof raw === 'string' ? raw : '';
  const proposed = isObject(raw) ? raw : extractJson(text);
  if (!proposed) {
    return [];
  }
  return validateTags(proposed);
}

/**
 * Tag a `.cook` source in place: classify it and merge the validated tags into
 * its metadata, returning the updated source and the tags applied. Returns the
 * source unchanged (and `tags: []`) when nothing was confidently tagged,
 * so it is always safe to call. Shared by `tag_recipe`, the tag API, and the
 * import flow so they all tag identically.
 *
 * @param source - The recipe's Cooklang source.
 * @param filename - The recipe's file name, used as its name when parsing.
 * @param env - Worker env, for the AI binding.
 * @returns The updated source and the tags that were applied.
 */
export async function tagCookSource(
  source: string,
  filename: string,
  env: CloudflareEnv,
): Promise<{ readonly source: string; readonly tags: readonly TagPair[] }> {
  const tags = await suggestTags(parseRecipe(source, filename), env);
  if (tags.length === 0) {
    return { source, tags: [] };
  }
  return { source: upsertMetadata(source, tags), tags };
}

/**
 * Like {@link tagCookSource}, but never throws: on any model or parsing failure
 * it returns the source untouched. Used on the import paths, where tags are a
 * nice-to-have and a flaky model call must not stop a recipe being saved.
 *
 * @param source - The recipe's Cooklang source.
 * @param filename - The recipe's file name, used as its name when parsing.
 * @param env - Worker env, for the AI binding.
 * @returns The tagged source, or the original when tagging fails.
 */
export async function tagCookSourceBestEffort(
  source: string,
  filename: string,
  env: CloudflareEnv,
): Promise<string> {
  try {
    const tagged = await tagCookSource(source, filename, env);
    return tagged.source;
  } catch {
    return source;
  }
}
