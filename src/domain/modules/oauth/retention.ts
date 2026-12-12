/**
 * @packageDocumentation
 *
 * How often the background clean-up runs: on about one request in a hundred, so
 * the work is spread over traffic without a scheduler. What is stale is decided
 * by `purgeOAuthData` in the identity module.
 */

/** The share of requests that start the clean-up. */
export const PURGE_PROBABILITY = 0.01;

/**
 * Whether this request should also sweep. `random` is a number in [0, 1), a
 * parameter so tests need no luck.
 *
 * @param random - a number in [0, 1)
 * @returns whether to sweep
 */
export function shouldPurge(random: number = unitRandom()): boolean {
  return random < PURGE_PROBABILITY;
}

/**
 * A number in [0, 1) from the platform's cryptographic random source.
 *
 * @returns the number
 */
export function unitRandom(): number {
  const [word = 0] = crypto.getRandomValues(new Uint32Array(1));
  return word / 2 ** 32;
}
