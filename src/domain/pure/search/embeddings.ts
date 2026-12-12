/**
 * @packageDocumentation
 *
 * Recipe embeddings for semantic search ("find similar", `find_recipes`, the
 * app's "what to eat?" box). We embed a compact text summary of each recipe
 * with Workers AI (bge-base-en, 768-dim), cache the vector in D1, and compare
 * with cosine similarity in the Worker. That is fast enough at per-user recipe
 * counts, and it needs no extra vector database.
 */

import type { ParsedRecipe } from '@/domain/pure/cooklang';

/** Workers AI embedding model (768-dimensional). */
const EMBED_MODEL = '@cf/baai/bge-base-en-v1.5';

/**
 * Build the text we embed for a recipe: title, metadata (cuisine, diet, …),
 * ingredient names and the method text. This is what "similarity" compares, so
 * it deliberately leans on the searchable, meaningful parts.
 */
export function buildEmbeddingText(recipe: Readonly<ParsedRecipe>): string {
  const meta = recipe.metadata.map(([k, v]) => `${k}: ${v}`).join('; ');
  const ingredients = recipe.ingredients.map((index) => index.name).join(', ');
  const method = recipe.steps
    .map((step) =>
      step
        .map((t) => {
          if (t.kind === 'text') {
            return t.text;
          }
          if (t.kind === 'timer') {
            return t.label;
          }
          return t.name;
        })
        .join(''),
    )
    .join(' ');
  return [recipe.title, meta, `Ingredients: ${ingredients}`, method]
    .filter(Boolean)
    .join('\n');
}

/**
 * Embed a string with Workers AI, returning the raw vector.
 *
 * @param env - Worker env, for the AI binding.
 * @param text - The text to embed.
 * @returns The embedding vector. Throws when the model returns none.
 */
export async function embedText(
  env: CloudflareEnv,
  text: string,
): Promise<readonly number[]> {
  const result: unknown = await env.AI.run(EMBED_MODEL, { text: [text] });
  const vector = firstVector(result);
  if (!vector || vector.length === 0) {
    throw new Error('Embedding produced no vector');
  }
  return vector;
}

/** The first vector in a Workers AI embedding response (`{ data: [[…]] }`), if any. */
function firstVector(result: unknown): readonly number[] | undefined {
  if (typeof result !== 'object' || result === null || !('data' in result)) {
    return undefined;
  }
  const first: unknown = Array.isArray(result.data)
    ? result.data[0]
    : undefined;
  return Array.isArray(first) && first.every((x) => typeof x === 'number')
    ? first
    : undefined;
}

/**
 * The dot product of two vectors over their first `length` components. Written
 * as one `reduce` over `a` (no copies), since this runs hundreds of thousands
 * of times when every recipe is compared with every other.
 */
function dotProduct(
  a: readonly number[],
  b: readonly number[],
  length: number,
): number {
  return a.reduce(
    (sum, x, index) => (index < length ? sum + x * (b[index] ?? 0) : sum),
    0,
  );
}

/** Cosine from a dot product and the two squared lengths (0 if either is zero). */
function cosineFrom(dot: number, squaredA: number, squaredB: number): number {
  if (squaredA === 0 || squaredB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(squaredA) * Math.sqrt(squaredB));
}

/**
 * Cosine similarity of two equal-dimension vectors (0 when either is zero).
 *
 * @param a - The first vector.
 * @param b - The second vector. Only the components both vectors share are compared.
 * @returns A score from -1 to 1, where higher means more alike.
 */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  const n = Math.min(a.length, b.length);
  return cosineFrom(
    dotProduct(a, b, n),
    dotProduct(a, a, n),
    dotProduct(b, b, n),
  );
}

/** A vector with its squared length worked out once, for many comparisons. */
export interface MeasuredVector {
  readonly vector: readonly number[];
  /** The sum of the squares of the components. */
  readonly squaredLength: number;
}

/** Measure a vector once so it can be compared with many others cheaply. */
export function measure(vector: readonly number[]): MeasuredVector {
  return {
    vector,
    squaredLength: dotProduct(vector, vector, vector.length),
  };
}

/**
 * Same answer as {@link cosineSimilarity} for two measured vectors, without
 * working out their lengths again. Comparing every recipe with every other
 * measures each vector once instead of once per pair, which is most of the
 * work. Vectors of different dimensions fall back to the plain function, since
 * their lengths would be over different components.
 *
 * @param a - The first measured vector.
 * @param b - The second measured vector.
 * @returns The same score that {@link cosineSimilarity} gives.
 */
export function cosineBetween(a: MeasuredVector, b: MeasuredVector): number {
  if (a.vector.length !== b.vector.length) {
    return cosineSimilarity(a.vector, b.vector);
  }
  return cosineFrom(
    dotProduct(a.vector, b.vector, a.vector.length),
    a.squaredLength,
    b.squaredLength,
  );
}
