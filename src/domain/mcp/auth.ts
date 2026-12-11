/**
 * @packageDocumentation
 *
 * Who is calling the MCP endpoint: the bearer token on the request, checked by
 * Better Auth's MCP guard (a signed JWT for this resource, issued by this
 * app's OAuth server), then resolved to the app's user and the scopes the
 * person approved. The verifier and user lookup are passed in, so the decision
 * can be tested without a database.
 */

import { requireMcpAuth } from '@better-auth/mcp';
import { eq } from 'drizzle-orm';
import { services } from '@/domain/services';

import { getDatabase } from '@/domain/db/client';
import { getUserById } from '@/domain/modules/identity/users';
import { user } from '@/domain/db/schema';
import { SCOPE_READ } from '@/domain/mcp/app';
import { bearerToken } from '@/domain/modules/oauth';
import { errorContext } from '@/utils/tracing';
import type { User } from '@/domain/modules/identity/users';

/** Who the request is from, or why it is not allowed in. */
export type McpAuth =
  /** No `Authorization: Bearer` header at all: start the sign-in flow. */
  | { readonly kind: 'no-token' }
  /** A token was sent but it is unknown, expired, revoked or for another server. */
  | { readonly kind: 'invalid-token' }
  /** A valid token: the user it belongs to and the scopes they approved. */
  | {
      readonly kind: 'ok';
      readonly user: Readonly<User>;
      readonly scope: readonly string[];
    };

/** The claims of a token the guard has verified. */
export interface VerifiedClaims {
  /** The sign-in user the token was issued to. */
  readonly sub?: string;
  /** The client the token was issued to. */
  readonly azp?: string;
  /** The approved scopes, space separated. */
  readonly scope?: string;
  /** When the token ends, in Unix seconds. */
  readonly exp?: number;
  readonly [name: string]: unknown;
}

/** What authenticating reaches out to. */
export interface McpAuthDeps {
  /**
   * Verify the bearer token of `request` for `resource`: the claims of a good
   * token, or `undefined` when the token is not good.
   */
  readonly verify: (
    request: Request,
    resource: string,
  ) => Promise<VerifiedClaims | undefined>;
  /** The app's user for a sign-in user id, if they still exist. */
  readonly findUser: (subject: string) => Promise<User | undefined>;
}

/**
 * Verify a bearer token with Better Auth's MCP guard. The guard answers with a
 * challenge for a bad token; the handler only runs for a good one, and hands
 * its claims back through `claims`.
 *
 * @param request - the request carrying the token
 * @param resource - the MCP resource the token must be issued for
 * @returns the claims, or `undefined` when the token is not good
 */
async function verifyWithBetterAuth(
  request: Request,
  resource: string,
): Promise<VerifiedClaims | undefined> {
  const verified = new Response(null, { status: 204 });
  const captured = Promise.withResolvers<VerifiedClaims>();
  const answer = await requireMcpAuth(
    services().identity.auth(),
    async (_request, claims) => {
      captured.resolve(claims);
      return verified;
    },
    { resource, challengeScopes: [SCOPE_READ] },
  )(request);
  return answer === verified ? captured.promise : undefined;
}

/**
 * The app's user linked to a sign-in user, read from the Better Auth `user`
 * row and then the `users` row it points at.
 *
 * @param subject - the sign-in user id, which is the token's `sub`
 * @returns the app's user, or undefined when there is none
 */
async function appUserOf(subject: string): Promise<User | undefined> {
  const db = getDatabase();
  const [link] = await db
    .select({ appUserId: user.appUserId })
    .from(user)
    .where(eq(user.id, subject))
    .limit(1);
  if (typeof link?.appUserId !== 'number') {
    return undefined;
  }
  return getUserById(db, link.appUserId);
}

/** The real verifier and user lookup. */
function liveDeps(): McpAuthDeps {
  return {
    verify: verifyWithBetterAuth,
    findUser: appUserOf,
  };
}

/**
 * What a token Better Auth issues looks like: three base64url parts joined by
 * dots. Anything else cannot be one of ours, so it is turned away before any
 * verification, which keeps a flood of made-up tokens off the database.
 */
const TOKEN_FORMAT = /^[\w-]{1,4096}\.[\w-]{1,4096}\.[\w-]{1,4096}$/u;

/**
 * Resolve the request's bearer token. `origin` is this site's public origin: a
 * token is only good for the MCP server it was issued for. `deps` is a function
 * so the database is not touched for requests that carry no token.
 *
 * @param request - the request
 * @param origin - the site's public origin
 * @param deps - the verifier and user lookup
 * @returns who is calling, or why not
 */
export async function authenticateMcpRequest(
  request: Request,
  origin: string,
  deps: () => McpAuthDeps = liveDeps,
): Promise<McpAuth> {
  const token = bearerToken(request);
  if (token === undefined) {
    return { kind: 'no-token' };
  }
  if (!TOKEN_FORMAT.test(token)) {
    return { kind: 'invalid-token' };
  }
  const { verify, findUser } = deps();
  const claims = await verify(request, `${origin}/mcp`);
  if (typeof claims?.sub !== 'string' || claims.sub === '') {
    return { kind: 'invalid-token' };
  }
  const person = await findUser(claims.sub);
  if (!person) {
    return { kind: 'invalid-token' };
  }
  // Who and which client, never the token itself.
  await errorContext.set({
    'user.id': person.id,
    'auth.method': 'mcp',
    'auth.client_id': typeof claims.azp === 'string' ? claims.azp : '',
  });
  const scope = (typeof claims.scope === 'string' ? claims.scope : '')
    .split(' ')
    .filter((each) => each !== '');
  return { kind: 'ok', user: person, scope };
}
