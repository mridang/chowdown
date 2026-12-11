/**
 * @packageDocumentation
 *
 * A person's Google Drive link: the access token to use, the Recipes folder,
 * and the `.cook` files in it. The refresh token is kept sealed on the person's
 * row; this service unseals it, trades it for a short-lived access token, and
 * forgets it when Google refuses it.
 */

import { decryptSecret } from '@/domain/pure/crypto';
import { errorMessage, logError } from '@/utils/log';
import { DriveClient } from './api';
import { accessTokenFor } from './token';
import { accessTokenKey } from './token-cache';
import { DriveNotConnectedError } from './access';
import { refreshAccessToken, revokeToken } from './oauth';
import type { DriveFile } from './api';
import type { AccessTokenCache } from './token-cache';
import type { DriveAccounts, DriveSecrets, DriveUser } from './ports';

/** The name of the folder made in a person's Drive. */
export const RECIPES_FOLDER_NAME = 'Recipes';

/** The MIME type the `.cook` files are stored with. */
const COOK_MIME = 'text/plain';

/** Talks to a person's Google Drive on their behalf. */
export class DriveService {
  /**
   * @param accounts - where the Drive link is stored
   * @param secrets - the keys and client credentials
   * @param tokens - the access tokens minted lately, shared across requests
   */
  constructor(
    private readonly accounts: DriveAccounts,
    private readonly secrets: DriveSecrets,
    private readonly tokens: AccessTokenCache,
  ) {}

  /**
   * A short-lived Drive access token for a person.
   * @param user - the person; must have connected Drive
   * @throws DriveNotConnectedError when Drive is not connected or was revoked
   */
  async accessTokenFor(user: Readonly<DriveUser>): Promise<string> {
    if (!user.refresh_token_enc) {
      throw new DriveNotConnectedError();
    }
    const sealed = user.refresh_token_enc;
    return this.tokens.resolve(accessTokenKey(user.id, sealed), async () =>
      accessTokenFor(sealed, {
        decrypt: async (stored) =>
          decryptSecret(stored, this.secrets.tokenKey()),
        refresh: async (refreshToken) =>
          refreshAccessToken({
            refreshToken,
            clientId: this.secrets.clientId(),
            clientSecret: this.secrets.clientSecret(),
          }),
        forget: async (stored) =>
          this.accounts.clearRefreshToken(user.id, stored),
      }),
    );
  }

  /** Drop every cached access token of a person (they left or reconnected). */
  forgetAccessTokens(userId: number): void {
    this.tokens.forgetUser(userId);
  }

  /** Make the Recipes folder in Drive if it is not there; returns its id. */
  async ensureRecipesFolder(accessToken: string): Promise<string> {
    return new DriveClient(accessToken).ensureFolder(RECIPES_FOLDER_NAME);
  }

  /**
   * The Recipes folder of a person, made and remembered on first use.
   * @param user - the person
   * @param accessToken - a Drive access token for them
   */
  async recipesFolderFor(
    user: Readonly<DriveUser>,
    accessToken: string,
  ): Promise<string> {
    if (user.recipes_folder_id) {
      return user.recipes_folder_id;
    }
    const folderId = await this.ensureRecipesFolder(accessToken);
    await this.accounts.setRecipesFolderId(user.id, folderId);
    return folderId;
  }

  /** The `.cook` files in a folder. */
  async listRecipeFiles(
    folderId: string,
    accessToken: string,
  ): Promise<readonly DriveFile[]> {
    const files = await new DriveClient(accessToken).listFiles(folderId);
    return files.filter((f) => f.name.toLowerCase().endsWith('.cook'));
  }

  /** The text of a file. */
  async getFileContent(fileId: string, accessToken: string): Promise<string> {
    return new DriveClient(accessToken).getContent(fileId);
  }

  /** Create a `.cook` file in a folder (the extension is added if missing). */
  async createRecipeFile(
    folderId: string,
    name: string,
    content: string,
    accessToken: string,
  ): Promise<DriveFile> {
    const filename = name.toLowerCase().endsWith('.cook')
      ? name
      : `${name}.cook`;
    return new DriveClient(accessToken).createFile({
      parentId: folderId,
      name: filename,
      mimeType: COOK_MIME,
      content,
    });
  }

  /** Replace the text of a file. */
  async updateRecipeFile(
    fileId: string,
    content: string,
    accessToken: string,
  ): Promise<void> {
    return new DriveClient(accessToken).updateContent(fileId, content);
  }

  /** Move a file to Drive's trash; says whether it was there. */
  async trashRecipeFile(
    fileId: string,
    accessToken: string,
  ): Promise<'trashed' | 'missing'> {
    return new DriveClient(accessToken).trashFile(fileId);
  }

  /**
   * Revoke the person's Google grant, best effort: a failure is logged and
   * never raised, so deleting an account is never blocked by it.
   */
  async revokeLogin(user: Readonly<DriveUser>): Promise<void> {
    if (!user.refresh_token_enc) {
      return;
    }
    try {
      const refreshToken = await decryptSecret(
        user.refresh_token_enc,
        this.secrets.tokenKey(),
      );
      await revokeToken(refreshToken);
    } catch (error) {
      logError({
        event: 'account.drive_login_revoke_failed',
        error: errorMessage(error),
      });
    }
  }
}
