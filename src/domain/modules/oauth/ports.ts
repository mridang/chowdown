/**
 * @packageDocumentation
 *
 * What the OAuth module needs from outside, as small interfaces it declares
 * itself. The composition root, or the MCP endpoint that owns the tools, hands
 * an object that satisfies them.
 */

/** What the MCP endpoint knows about the scope each of its tools needs. */
export interface ToolScopes {
  /**
   * The scope the named tool needs, or undefined for a name no tool has.
   * @param name - A tool name, which is untrusted.
   */
  scopeOf(name: string): string | undefined;
}
