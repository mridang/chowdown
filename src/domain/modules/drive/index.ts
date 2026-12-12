/**
 * @packageDocumentation
 *
 * A person's Google Drive link: the access token to use, the Recipes folder and
 * the `.cook` files in it. The Drive tokens stay on the `users` row; the module
 * reads them through the {@link DriveAccounts} port that the identity module
 * satisfies. The stateless pieces (the Drive and Google HTTP clients, the
 * connect link, the grant check) are in `@/domain/pure/drive` so views and
 * routes can use them without server code.
 *
 * @example
 * ```ts
 * import { AccessTokenCache, DriveService } from '@/domain/modules/drive';
 *
 * const drive = new DriveService(accounts, secrets, new AccessTokenCache());
 * const token = await drive.accessTokenFor(user);
 * const files = await drive.listRecipeFiles(folderId, token);
 * ```
 */

export { AccessTokenCache, DriveService } from './service';
export {
  ACCESS_TOKEN_MAX_AGE_SECONDS,
  ACCESS_TOKEN_SAFETY_SECONDS,
  COOK_MIME,
  MAX_CACHED_TOKENS,
  RECIPES_FOLDER_NAME,
  type AccessTokenCacheOptions,
  type MintedToken,
  type RefreshParams,
} from './model';
export type { DriveAccounts, DriveSecrets, DriveUser } from './ports';
