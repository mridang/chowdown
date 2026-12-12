/**
 * @packageDocumentation
 *
 * Whether a person has connected their Google Drive. Signing in and connecting
 * Drive are separate steps, so someone can be signed in with no Drive access.
 * They can look around, but anything that reads or writes their recipe files
 * needs the connection first. Connecting stores a sealed refresh token. When
 * Google rejects that token later, the token is cleared, so "has a token" is the
 * whole test.
 */

/** Matches the error text Google gives when a refresh token has expired or been revoked. */
const INVALID_GRANT = /invalid_grant/iu;

/** Thrown when something needs Drive and the person has not connected it. The message is fixed. */
export class DriveNotConnectedError extends Error {
  /** The error name, so a log line shows the class. */
  override readonly name = 'DriveNotConnectedError';

  /** Create the error with the fixed message. */
  constructor() {
    super('Google Drive is not connected');
  }
}

/**
 * Whether the person has a Drive connection, which is a stored refresh token.
 *
 * @param user - The user row. Only `refresh_token_enc` is read.
 * @returns `true` when a sealed refresh token is stored.
 */
export function isDriveConnected(
  user: Readonly<{ refresh_token_enc: string | null }>,
): boolean {
  return Boolean(user.refresh_token_enc);
}

/**
 * Whether a person who is not connected used to be. A Recipes folder on record
 * means Google stopped accepting the stored login, or the person removed
 * chowdown. The wording then says "reconnect" rather than "connect".
 *
 * @param user - The user row. Only `recipes_folder_id` is read.
 * @returns `true` when a Recipes folder id is on record.
 */
export function wasDriveConnected(
  user: Readonly<{ recipes_folder_id: string | null }>,
): boolean {
  return Boolean(user.recipes_folder_id);
}

/**
 * The address that starts connecting Drive, which returns the person to
 * `returnTo` afterwards.
 *
 * @param returnTo - Where to send the person once the connection is made.
 * @param options - Set `force` to send the person to Google even when a stored login is on record. A page uses this when it already knows Drive is not usable, because a stored login that can no longer be unsealed would otherwise look like a working connection.
 * @returns The path of the connect route, with its query string if any.
 */
export function driveConnectHref(
  returnTo?: string,
  options: Readonly<{ force?: boolean }> = {},
): string {
  const text = new URLSearchParams([
    ...(returnTo ? [['returnTo', returnTo]] : []),
    ...(options.force ? [['force', '1']] : []),
  ]).toString();
  return text ? `/auth/drive?${text}` : '/auth/drive';
}

/**
 * Why the last attempt to connect did not take. `denied` means the person
 * unticked the Drive permission. `error` covers every other failure.
 */
export type DriveAttempt = 'denied' | 'error';

/**
 * Where a failed Drive connection lands: the recipe list, which explains what
 * happened and offers to try again. The reason is a fixed word, never anything
 * Google sent back.
 *
 * @param result - The fixed reason for the failed attempt.
 * @returns The path of the recipe list with the reason in `?drive=`.
 */
export function driveResultPath(result: DriveAttempt): string {
  return `/app?drive=${result}`;
}

/**
 * Read the `?drive=` value off a page's query string, ignoring anything unexpected.
 *
 * @param value - The raw query value, which can be repeated.
 * @returns The attempt, or `undefined` when the value is absent or not a known reason.
 */
export function driveAttemptOf(
  value: string | readonly string[] | undefined,
): DriveAttempt | undefined {
  const one = typeof value === 'string' ? value : value?.[0];
  return one === 'denied' || one === 'error' ? one : undefined;
}

/**
 * Whether an error means Google rejected the stored login, because the refresh
 * token expired or was revoked. A transient network or Drive error does not
 * count, and neither does a problem on our side. A rotated client secret answers
 * `invalid_client`, and that must not wipe every person's connection. Only the
 * first kind sends the person back to connect Drive again.
 *
 * @param error - The error that was thrown, or any other value.
 * @returns `true` when the error text contains `invalid_grant`.
 */
export function isAuthFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return INVALID_GRANT.test(message);
}

/**
 * Whether the session cookie's Drive hint disagrees with the database, which
 * means the cookie needs reissuing. A cookie from before the hint existed counts
 * as out of date, since reissuing it once saves a database read on every page.
 *
 * @param hint - The Drive hint stored in the cookie, or `undefined` for a cookie from before the hint existed.
 * @param connected - Whether the database says the person is connected.
 * @returns `true` when the cookie must be reissued.
 */
export function sessionHintStale(
  // eslint-disable-next-line sonarjs/bool-param-default -- a cookie from before the hint existed is undefined, and every caller passes it explicitly
  hint: boolean | undefined,
  connected: boolean,
): boolean {
  return hint !== connected;
}
