/**
 * @packageDocumentation
 *
 * The types and constants of the drive module: the name of the folder made in
 * a person's Drive, how long minted access tokens are reused, and the shape of
 * a minted token. The Drive file and Google response types live next to the
 * HTTP clients in `@/domain/pure/drive`.
 */

/** The name of the folder made in a person's Drive. */
export const RECIPES_FOLDER_NAME = 'Recipes';

/** The MIME type the `.cook` files are stored with. */
export const COOK_MIME = 'text/plain';

/** The longest an access token is kept, whatever Google says (55 minutes). */
export const ACCESS_TOKEN_MAX_AGE_SECONDS = 55 * 60;

/** How long before Google's stated expiry a token stops being reused (5 minutes). */
export const ACCESS_TOKEN_SAFETY_SECONDS = 5 * 60;

/** How many people's tokens one instance remembers before the oldest is dropped. */
export const MAX_CACHED_TOKENS = 200;

/** A freshly minted access token and how long Google says it lives. */
export interface MintedToken {
  /** The bearer token to send to Drive. */
  readonly access_token: string;
  /** Seconds Google says the token stays valid. */
  readonly expires_in: number;
}

/** What {@link AccessTokenCache} can be tuned with; tests move the clock. */
export interface AccessTokenCacheOptions {
  /** The clock in epoch milliseconds. */
  readonly now?: () => number;
  /** How many tokens to remember before the oldest is dropped. */
  readonly maxEntries?: number;
}

/** The inputs of a refresh-token exchange. */
export interface RefreshParams {
  /** The unsealed refresh token. */
  readonly refreshToken: string;
  /** The Google OAuth client id. */
  readonly clientId: string;
  /** The Google OAuth client secret. */
  readonly clientSecret: string;
}
