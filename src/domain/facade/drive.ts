/**
 * @packageDocumentation
 *
 * A temporary facade: the old function names for the Drive calls, each
 * delegating to `services().drive`. The recipe code that still calls them moves
 * to services and workflows in this pull request's last commits, and this file
 * goes with it.
 */

import { services } from '@/domain/services';
import type { DriveUser } from '@/domain/modules/drive';

type Drive = ReturnType<typeof services>['drive'];

export const getUserAccessToken = async (
  user: Readonly<DriveUser>,
): Promise<string> => services().drive.accessTokenFor(user);

export const forgetAccessTokens = (userId: number): void => {
  services().drive.forgetAccessTokens(userId);
};

export const ensureRecipesFolder = async (
  ...args: Parameters<Drive['ensureRecipesFolder']>
): Promise<string> => services().drive.ensureRecipesFolder(...args);

export const recipesFolderFor = async (
  ...args: Parameters<Drive['recipesFolderFor']>
): Promise<string> => services().drive.recipesFolderFor(...args);

export const listRecipeFiles = async (
  ...args: Parameters<Drive['listRecipeFiles']>
): ReturnType<Drive['listRecipeFiles']> =>
  services().drive.listRecipeFiles(...args);

export const getFileContent = async (
  ...args: Parameters<Drive['getFileContent']>
): Promise<string> => services().drive.getFileContent(...args);

export const createRecipeFile = async (
  ...args: Parameters<Drive['createRecipeFile']>
): ReturnType<Drive['createRecipeFile']> =>
  services().drive.createRecipeFile(...args);

export const updateRecipeFile = async (
  ...args: Parameters<Drive['updateRecipeFile']>
): Promise<void> => services().drive.updateRecipeFile(...args);

export const trashRecipeFile = async (
  ...args: Parameters<Drive['trashRecipeFile']>
): ReturnType<Drive['trashRecipeFile']> =>
  services().drive.trashRecipeFile(...args);

export const revokeDriveLogin = async (
  user: Readonly<DriveUser>,
): Promise<void> => services().drive.revokeLogin(user);
