/**
 * @packageDocumentation
 *
 * A person's Google Drive link: the Google sign-in client, the Drive API
 * client, the access token to use, the Recipes folder and the `.cook` files in
 * it. The Drive tokens stay on the `users` row; the module reads them through
 * the {@link DriveAccounts} port that the identity module satisfies.
 *
 * @example
 * ```ts
 * import { DriveService } from '@/domain/modules/drive';
 *
 * const drive = new DriveService(accounts, secrets, cache);
 * const token = await drive.accessTokenFor(user);
 * const files = await drive.listRecipeFiles(folderId, token);
 * ```
 */

export { DriveService, RECIPES_FOLDER_NAME } from './service';
export type { DriveAccounts, DriveSecrets, DriveUser } from './ports';
export {
  DriveNotConnectedError,
  driveAttemptOf,
  driveConnectHref,
  driveResultPath,
  isAuthFailure,
  isDriveConnected,
  sessionHintStale,
  wasDriveConnected,
  type DriveAttempt,
} from './access';
export {
  checkDriveGrant,
  type DriveGrant,
  type DriveGrantCheck,
} from './grant';
export {
  DRIVE_SCOPE,
  DRIVE_SCOPES,
  buildDriveAuthUrl,
  grantedDrive,
  refreshAccessToken,
  revokeToken,
} from './oauth';
export {
  ACCESS_TOKEN_MAX_AGE_SECONDS,
  ACCESS_TOKEN_SAFETY_SECONDS,
  accessTokenKey,
  createAccessTokenCache,
  type AccessTokenCache,
  type MintedToken,
} from './token-cache';
export { DriveClient, isDriveFileId, type DriveFile } from './api';
export { GoogleOAuthClient, SIGN_IN_SCOPES } from './google';
