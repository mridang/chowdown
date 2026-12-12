/**
 * A Workers environment for a test: only the bindings the code under test
 * reads are given, the rest of the real one is not needed.
 */
export function fakeEnv(
  bindings: Readonly<Record<string, unknown>>,
): CloudflareEnv {
  return bindings as unknown as CloudflareEnv;
}
