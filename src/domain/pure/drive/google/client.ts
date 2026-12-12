/**
 * @packageDocumentation
 *
 * Server-side Google OAuth 2.0 client, built on {@link JsonClient}. It builds the
 * consent URL, trades an authorization code or a refresh token for tokens, reads
 * the signed-in person's identity, and gives a token back to Google for
 * revocation. It runs on the Worker, so the client secret never reaches a browser.
 *
 * Every network method returns a {@link Result} and never throws for an HTTP or
 * decode error. Turning a failure into an exception, and the messages the
 * auth-failure checks parse, is the domain's job (see `src/app/_auth`).
 *
 * Signing in asks only for identity (`openid`, `email`, `profile`). Those scopes
 * are non-sensitive and need no Google security assessment. An app that asks for
 * more builds its own request with {@link GoogleOAuthClient.authUrl} and
 * {@link GoogleOAuthClient.exchangeCode}.
 */

import { JsonClient } from '@/domain/pure/client';
import {
  AccessTokenResponseSchema,
  GoogleUserResponseSchema,
  TokenResponseSchema,
} from '@/domain/pure/drive/google/models';
import type { Result } from '@/domain/pure/client';

import type {
  AccessTokenResponse,
  ExchangeCodeRequest,
  GoogleUserResponse,
  RefreshTokenRequest,
  RevokeTokenRequest,
  RevokeTokenResponse,
  TokenResponse,
} from '@/domain/pure/drive/google/models';

/**
 * What signing in asks Google for: who the person is, and nothing else. None of
 * these scopes is sensitive, so the app needs no Google security assessment for
 * them. @public
 */
export const SIGN_IN_SCOPES = ['openid', 'email', 'profile'] as const;

/** Where people are sent to approve the request. */
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
/** Where codes and refresh tokens are traded for access tokens. */
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
/** Who the person behind an access token is. */
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';
/** Where a token (and the grant behind it) is given back to Google. */
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

/** A request that posts `form` as `application/x-www-form-urlencoded`. */
function formPost(form: Readonly<Record<string, string>>): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  };
}

/** The client id and client secret that a Google OAuth app is registered with. @public */
export interface GoogleOAuthCredentials {
  /** The OAuth client id Google issued for the app. */
  readonly clientId: string;
  /** Needed only for the token-endpoint exchanges, not for building a consent URL. */
  readonly clientSecret?: string;
}

/**
 * Server-side Google OAuth 2.0 client for one registered app. It builds consent
 * URLs, exchanges codes and refresh tokens for access tokens, reads who the
 * person is, and revokes a token. The client secret stays on the server.
 */
export class GoogleOAuthClient {
  readonly #credentials: GoogleOAuthCredentials;
  readonly #fetch: typeof fetch;
  readonly #http: JsonClient;

  /**
   * Create a client for one registered app. Each method passes an absolute
   * endpoint as the request path, so the JSON client's base is empty.
   *
   * @param credentials - The app's client id, and its client secret for the token exchanges.
   * @param fetcher - Replaces the global `fetch`, for tests.
   */
  constructor(credentials: GoogleOAuthCredentials, fetcher?: typeof fetch) {
    this.#credentials = credentials;
    // Resolve the global fetch lazily so a test that swaps it still takes effect.
    this.#fetch = fetcher ?? (async (input, init) => fetch(input, init));
    this.#http = new JsonClient('', this.#fetch);
  }

  /**
   * Build the Google consent URL that the person's browser is redirected to. The
   * scopes are joined with spaces. `state` is the one-time value the callback
   * checks, and `extra` adds query parameters for an ask that needs them, such as
   * `access_type=offline`. Signing in needs none.
   *
   * @param params - The redirect URI, the state value, the scopes to ask for, and any extra query parameters.
   * @returns The full consent URL.
   */
  authUrl(
    params: Readonly<{
      redirectUri: string;
      state: string;
      scopes: readonly string[];
      extra?: Readonly<Record<string, string>>;
    }>,
  ): string {
    const query = new URLSearchParams({
      client_id: this.#credentials.clientId,
      redirect_uri: params.redirectUri,
      response_type: 'code',
      scope: params.scopes.join(' '),
      ...params.extra,
      state: params.state,
    });
    return `${AUTH_ENDPOINT}?${query}`;
  }

  /**
   * Return the client secret. Throws when the app was built without one, since
   * a token exchange cannot run without it.
   */
  #secret(): string {
    const secret = this.#credentials.clientSecret;
    if (!secret) {
      throw new Error('clientSecret is required for a token exchange');
    }
    return secret;
  }

  /**
   * Exchange an authorization code for tokens. The access token is always
   * returned. The refresh token is present only on a first consent, or when the
   * request asked for `prompt=consent`.
   *
   * @param request - The code from the callback, and the redirect URI it was issued for.
   * @returns The token answer, or a failed {@link Result} when Google refuses it.
   */
  async exchangeCode(
    request: ExchangeCodeRequest,
  ): Promise<Result<TokenResponse>> {
    return this.#http.request(
      {
        path: TOKEN_ENDPOINT,
        init: formPost({
          code: request.code,
          client_id: this.#credentials.clientId,
          client_secret: this.#secret(),
          redirect_uri: request.redirectUri,
          grant_type: 'authorization_code',
        }),
      },
      TokenResponseSchema,
    );
  }

  /**
   * Mint a fresh access token from a stored refresh token. Access tokens are
   * short-lived, so the app calls this for each request, and the headless MCP and
   * sync paths call it as well.
   *
   * @param request - The stored refresh token.
   * @returns The new access token and its lifetime, or a failed {@link Result} when Google refuses it.
   */
  async refreshAccessToken(
    request: RefreshTokenRequest,
  ): Promise<Result<AccessTokenResponse>> {
    return this.#http.request(
      {
        path: TOKEN_ENDPOINT,
        init: formPost({
          refresh_token: request.refreshToken,
          client_id: this.#credentials.clientId,
          client_secret: this.#secret(),
          grant_type: 'refresh_token',
        }),
      },
      AccessTokenResponseSchema,
    );
  }

  /**
   * Read the identity of the person behind an access token from the OpenID
   * userinfo endpoint. Only `sub` is always present. The other fields depend on
   * the scopes that were granted.
   *
   * @param accessToken - An access token whose grant includes `openid`.
   * @returns The identity, or a failed {@link Result} when Google refuses the token.
   */
  async getUserInfo(accessToken: string): Promise<Result<GoogleUserResponse>> {
    return this.#http.request(
      {
        path: USERINFO_ENDPOINT,
        init: { headers: { Authorization: `Bearer ${accessToken}` } },
      },
      GoogleUserResponseSchema,
    );
  }

  /**
   * Give a token back to Google, which ends chowdown's access on Google's side.
   * Revoking a refresh token also revokes every access token minted from it.
   * Google answers with an empty body, so this method sends a direct fetch and
   * returns the status and raw text itself rather than decoding JSON. It returns
   * `ok: false` on a non-2xx answer and does not throw.
   *
   * @param request - The token to revoke, either a refresh token or an access token.
   * @returns The revocation result, with the HTTP status and the raw body.
   */
  async revoke(
    request: RevokeTokenRequest,
  ): Promise<Result<RevokeTokenResponse>> {
    const response = await this.#fetch(
      REVOKE_ENDPOINT,
      formPost({ token: request.token }),
    );
    const raw = await response.text();
    return response.ok
      ? { ok: true, value: {}, raw, status: response.status }
      : {
          ok: false,
          error: `http ${response.status}`,
          raw,
          status: response.status,
        };
  }
}
