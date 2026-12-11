/**
 * @packageDocumentation
 *
 * This app's sign-in and OAuth server: the values the shared OAuth library
 * (`@/lib/oauth`) is configured with. People sign in with Google; assistants
 * connect through the OAuth server, whose scopes and protected resource are
 * chowdown's. The app's own `users` row is claimed on a person's first sign-in
 * through Better Auth and linked from the sign-in user by `appUserId`, so it is
 * never derived from the Better Auth user id (those ids are text).
 */

import { OAuth } from '@/lib/oauth';
import { claimUser } from '@/domain/db/users';
import { createMetadataFetch } from '@/domain/auth/client-metadata';
import { MCP_URL, SITE_NAME, SITE_URL } from '@/domain/site';
import { SCOPE_READ, SCOPE_WRITE } from '@/domain/mcp/app';
import {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  verification,
} from '@/domain/db/schema';
import type { OAuthInstance, OAuthProvider } from '@/lib/oauth';
import type { Database } from '@/domain/db/client';

/** Where Better Auth serves its endpoints. */
export const AUTH_BASE_PATH = '/api/auth';

/** The tables Better Auth reads and writes, by the names it looks them up under. */
const authTables = {
  user,
  session,
  account,
  verification,
  jwks,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};

/** The extra columns of the sign-in user: the link to the app's own row. */
const USER_FIELDS = {
  appUserId: { type: 'number', required: false, input: false },
} as const;

/** The Better Auth instance of this app. */
export type AppAuth = OAuthInstance<typeof USER_FIELDS>;

/** What sign-in is set up with. */
export interface AppAuthOptions {
  /** The database the Better Auth and app tables live in. */
  readonly database: Database;
  /** The public origin of the site. */
  readonly baseUrl?: string;
  /** The secret that signs sessions (the one the app already has). */
  readonly secret: string;
  /** Google's client registration (the one the app already has). */
  readonly google: OAuthProvider;
  /** The fetch used for client metadata documents. */
  readonly fetcher?: typeof fetch;
}

/**
 * The Better Auth instance of this app.
 *
 * @param options - what sign-in is set up with
 * @returns the instance
 */
export function createAppAuth(options: Readonly<AppAuthOptions>): AppAuth {
  return new OAuth({
    name: SITE_NAME,
    baseUrl: options.baseUrl ?? SITE_URL,
    secret: options.secret,
    database: options.database,
    schema: authTables,
    providers: { google: options.google },
    trustedProviders: ['google'],
    basePath: AUTH_BASE_PATH,
    scopes: ['openid', SCOPE_READ, SCOPE_WRITE],
    resource: MCP_URL,
    pages: { login: '/', consent: '/oauth/authorize' },
    clientMetadata: {
      fetchResource: createMetadataFetch(options.fetcher),
      profile: 'mcp-2026-07-28',
    },
    userFields: USER_FIELDS,
    onSignUp: async (created) => {
      const row = await claimUser(options.database, {
        email: created.email,
        name: created.name,
        picture: created.image ?? undefined,
      });
      return { appUserId: row.id };
    },
  }).instance;
}
