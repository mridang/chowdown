/**
 * @packageDocumentation
 *
 * The sign-in and OAuth server of the app, built from the tables and the user
 * lookup the composition root hands in. Nothing here knows which module owns
 * which table.
 */

import { OAuth } from '@/lib/oauth';
import { isPublicWebUrl } from '@/utils/url';
import { MCP_URL, SITE_NAME, SITE_URL } from '@/domain/pure/site';
import { SignInFlow } from './flow';
import {
  AUTH_BASE_PATH,
  MAX_METADATA_BYTES,
  METADATA_TIMEOUT_MS,
  OAUTH_SCOPES,
  USER_FIELDS,
} from './model';
import type {
  AppAuth,
  AppAuthOptions,
  AuthTables,
  MetadataFetch,
  ProfileClaimer,
} from './model';

/**
 * Builds this app's sign-in and OAuth server: the values the shared OAuth
 * library is configured with. People sign in with Google; assistants connect
 * through the OAuth server, whose scopes and protected resource are chowdown's.
 * The app's own `users` row is claimed on a person's first sign-in and linked
 * from the sign-in user by `appUserId`, never derived from the Better Auth user
 * id (those ids are text).
 */
export class AppAuthFactory {
  /**
   * @param users - where a person's `users` row is claimed on first sign-in
   * @param tables - every table the sign-in and OAuth servers read and write, by name
   * @param flow - the round trip's addresses
   */
  constructor(
    private readonly users: ProfileClaimer,
    private readonly tables: AuthTables,
    private readonly flow: SignInFlow = new SignInFlow(),
  ) {}

  /**
   * How the OAuth server reads a connecting app's metadata document. The
   * shared library's transport is Node-only, so this one uses `fetch`: the
   * address must be an HTTPS address of a named public host (never an IP
   * literal), redirects are never followed, the wait is bounded, and the answer
   * is cut off at a small size.
   *
   * @param fetcher - the `fetch` to ask with
   * @returns the function the OAuth server calls for a document
   */
  metadataFetch(fetcher: typeof fetch = fetch): MetadataFetch {
    return async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.protocol !== 'https:' || !isPublicWebUrl(url.href)) {
        return new Response(null, { status: 400 });
      }
      const response = await fetcher(url, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
      });
      const body = await response.arrayBuffer();
      return body.byteLength > MAX_METADATA_BYTES
        ? new Response(null, { status: 502 })
        : new Response(body, {
            status: response.status,
            headers: response.headers,
          });
    };
  }

  /**
   * The Better Auth instance of this app.
   *
   * @param options - what sign-in is set up with
   * @returns the instance
   */
  create(options: Readonly<AppAuthOptions>): AppAuth {
    const baseUrl = options.baseUrl ?? SITE_URL;
    return new OAuth({
      name: SITE_NAME,
      baseUrl,
      secret: options.secret,
      database: options.database,
      schema: this.tables,
      providers: {
        google: {
          ...options.google,
          redirectURI: this.flow.googleRedirectUri(baseUrl),
        },
      },
      trustedProviders: ['google'],
      basePath: AUTH_BASE_PATH,
      scopes: OAUTH_SCOPES,
      resource: MCP_URL,
      pages: { login: '/', consent: '/oauth/consent' },
      dynamicClientRegistration: true,
      clientMetadata: {
        fetchResource: this.metadataFetch(options.fetcher),
        profile: 'mcp-2026-07-28',
      },
      userFields: USER_FIELDS,
      onSignUp: async (created) => {
        const row = await this.users.claim({
          email: created.email,
          name: created.name,
          picture: created.image ?? undefined,
        });
        return { appUserId: row.id };
      },
    }).instance;
  }
}
