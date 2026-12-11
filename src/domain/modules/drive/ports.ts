/**
 * @packageDocumentation
 *
 * What the drive module needs from outside, as small interfaces it declares
 * itself. The Drive tokens still live on the person's `users` row, so the
 * identity module satisfies {@link DriveAccounts}; the composition root builds
 * the object.
 */

/** The part of a person's row that the Drive link needs. */
export interface DriveUser {
  readonly id: number;
  /** The Drive refresh token, sealed; null until Drive is connected. */
  readonly refresh_token_enc: string | null;
  /** The Drive id of the Recipes folder, if one was made. */
  readonly recipes_folder_id: string | null;
}

/** Where a person's Drive link is stored. */
export interface DriveAccounts {
  /** Remember the Drive id of the person's Recipes folder. */
  setRecipesFolderId(userId: number, folderId: string): Promise<void>;
  /** Forget the sealed refresh token, only if it is still `onlyIf` when given. */
  clearRefreshToken(userId: number, onlyIf?: string): Promise<void>;
}

/** The secrets a Drive call needs, read from the platform when used. */
export interface DriveSecrets {
  /** The key that seals refresh tokens. */
  tokenKey(): string;
  /** The Google OAuth client id. */
  clientId(): string;
  /** The Google OAuth client secret. */
  clientSecret(): string;
}
