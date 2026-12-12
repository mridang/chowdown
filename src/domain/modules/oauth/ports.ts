/**
 * @packageDocumentation
 *
 * What the OAuth module needs from outside, as small interfaces it declares
 * itself. The composition root hands an object that satisfies each one: the
 * MCP endpoint, which owns the tools, for the scopes, and the identity module,
 * which owns the sign-in users, for the owners of a connection.
 */

/** What the MCP endpoint knows about the scope each of its tools needs. */
export interface ToolScopes {
  /**
   * The scope the named tool needs, or undefined for a name no tool has.
   *
   * @param name - a tool name, which is untrusted
   */
  scopeOf(name: string): string | undefined;
}

/** Finds the sign-in user that an app user signs in as. */
export interface ConnectionOwners {
  /**
   * The id Better Auth gave the person, which every OAuth row carries as its
   * `user_id`, or undefined when the person has never signed in.
   *
   * @param appUserId - the app's own user id
   */
  authUserIdOf(appUserId: number): Promise<string | undefined>;
}
