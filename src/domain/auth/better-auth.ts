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
import { runtime } from '@/lib/cloudflare';
import { claimUser } from '@/domain/db/users';
import { getDatabase } from '@/domain/db/client';
import { createMetadataFetch } from '@/domain/auth/client-metadata';
import { MCP_URL, SITE_NAME, SITE_URL } from '@/domain/pure/site';
import { SCOPE_READ, SCOPE_WRITE } from '@/domain/mcp/app';
import { GOOGLE_CALLBACK_PATH } from '@/domain/auth/app';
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
 * The Google callback address registered with Google: this site's origin and
 * {@link GOOGLE_CALLBACK_PATH}. Sign-in and the Drive consent flow send the same
 * address, so both round trips come back to one route.
 *
 * @param baseUrl - the site's public origin
 * @returns the full callback address
 */
export function googleRedirectUri(baseUrl: string = SITE_URL): string {
  return `${baseUrl}${GOOGLE_CALLBACK_PATH}`;
}

/**
 * The Better Auth instance of this app.
 *
 * @param options - what sign-in is set up with
 * @returns the instance
 */
export function createAppAuth(options: Readonly<AppAuthOptions>): AppAuth {
  const baseUrl = options.baseUrl ?? SITE_URL;
  return new OAuth({
    name: SITE_NAME,
    baseUrl,
    secret: options.secret,
    database: options.database,
    schema: authTables,
    providers: {
      google: {
        ...options.google,
        redirectURI: googleRedirectUri(baseUrl),
      },
    },
    trustedProviders: ['google'],
    basePath: AUTH_BASE_PATH,
    scopes: ['openid', SCOPE_READ, SCOPE_WRITE],
    resource: MCP_URL,
    pages: { login: '/', consent: '/oauth/consent' },
    dynamicClientRegistration: true,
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

/**
 * The Better Auth instance for the current request, built from the Worker's
 * settings and database. Callers check the settings first (see `sign-in.ts`).
 *
 * @returns the instance
 */
export function appAuth(): AppAuth {
  const env = runtime.env();
  return createAppAuth({
    database: getDatabase(),
    secret: env.SESSION_SECRET,
    google: {
      clientId: env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
    },
  });
}

/**
 * Only the Set-Cookie headers of a Better Auth answer, as a new `Headers`. Each
 * cookie stays its own header, so none is lost when the answer is passed on.
 *
 * @param answered - the headers Better Auth answered with
 * @returns a `Headers` holding just the cookies
 */
export function cookieHeaders(answered: Headers): Headers {
  return new Headers(
    answered
      .getSetCookie()
      .map((cookie): [string, string] => ['set-cookie', cookie]),
  );
}
