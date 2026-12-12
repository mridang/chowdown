/**
 * @packageDocumentation
 *
 * A person's Google Drive link. {@link DriveService} unseals the stored refresh
 * token, trades it for a short-lived access token, forgets the token when
 * Google refuses it, and reads and writes the `.cook` files in the Recipes
 * folder. {@link AccessTokenCache} keeps minted tokens for most of their life
 * so a page that touches Drive does not call Google every time.
 */

import { decryptSecret } from '@/domain/pure/crypto';
import { errorMessage, logError } from '@/utils/log';
import { DriveClient } from '@/domain/pure/drive/api';
import {
  DriveNotConnectedError,
  isAuthFailure,
} from '@/domain/pure/drive/access';
import { GoogleOAuthClient } from '@/domain/pure/drive/google';
import {
  ACCESS_TOKEN_MAX_AGE_SECONDS,
  ACCESS_TOKEN_SAFETY_SECONDS,
  COOK_MIME,
  MAX_CACHED_TOKENS,
  RECIPES_FOLDER_NAME,
} from './model';
import type { DriveFile } from '@/domain/pure/drive/api';
import type { AccessTokenResponse } from '@/domain/pure/drive/google';
import type {
  AccessTokenCacheOptions,
  MintedToken,
  RefreshParams,
} from './model';
import type { DriveAccounts, DriveSecrets, DriveUser } from './ports';

/** A token with the moment (epoch ms) after which it must not be reused. */
interface Entry {
  readonly token: string;
  readonly reusableUntil: number;
}

/**
 * An in-memory cache of Google access tokens. A token lasts about an hour and
 * costs a round trip to Google (plus decrypting the refresh token) to mint, so
 * keeping it turns that into one call an hour per person per server instance.
 *
 * The cache lives in the memory of the running Worker instance and is simply
 * empty after a restart or on another instance, which costs one extra mint.
 * Entries are keyed by the person AND the sealed refresh token they came from,
 * so a token is never handed to someone else and a reconnect stops using the
 * old entry at once.
 */
export class AccessTokenCache {
  private entries: ReadonlyMap<string, Promise<Entry>> = new Map();

  private readonly now: () => number;

  private readonly maxEntries: number;

  /** @param options - the clock and the size bound; both default sensibly */
  constructor(options: AccessTokenCacheOptions = {}) {
    this.now = options.now ?? Date.now;
    this.maxEntries = options.maxEntries ?? MAX_CACHED_TOKENS;
  }

  /** The cache key for a person's login: who, and which stored refresh token. */
  static keyFor(userId: number, sealed: string): string {
    return `${userId}:${sealed}`;
  }

  /**
   * The cached token for `key` while it is still fresh, otherwise a newly
   * minted one, which is then cached. Callers that ask while a mint is in
   * flight share it instead of each asking Google. A failed mint is never
   * cached: the next caller tries again.
   */
  async resolve(
    key: string,
    mint: () => Promise<MintedToken>,
  ): Promise<string> {
    const existing = this.entries.get(key);
    if (existing) {
      const cached = await existing.catch(() => undefined);
      if (cached && cached.reusableUntil > this.now()) {
        return cached.token;
      }
    }
    return this.mintAndRemember(key, mint);
  }

  /** Forget every token held for a person. */
  forgetUser(userId: number): void {
    const prefix = `${userId}:`;
    this.entries = new Map(
      [...this.entries].filter(([key]) => !key.startsWith(prefix)),
    );
  }

  /** Mint a token and work out how long it may be reused. */
  async mintEntry(mint: () => Promise<MintedToken>): Promise<Entry> {
    const minted = await mint();
    const reuseSeconds = Math.min(
      ACCESS_TOKEN_MAX_AGE_SECONDS,
      minted.expires_in - ACCESS_TOKEN_SAFETY_SECONDS,
    );
    return {
      token: minted.access_token,
      reusableUntil: this.now() + reuseSeconds * 1000,
    };
  }

  /**
   * Keep `pending` under `key`, dropping the oldest entries past the bound.
   * The map is replaced rather than changed, so a reader never sees it half
   * updated.
   */
  remember(key: string, pending: Promise<Entry>): void {
    const kept = [...this.entries].filter(([other]) => other !== key);
    const all = [...kept, [key, pending] as const];
    this.entries = new Map(
      all.slice(Math.max(0, all.length - this.maxEntries)),
    );
  }

  /** Mint a token, remember the attempt under `key`, and answer with the token. */
  async mintAndRemember(
    key: string,
    mint: () => Promise<MintedToken>,
  ): Promise<string> {
    const pending = this.mintEntry(mint);
    this.remember(key, pending);
    try {
      const minted = await pending;
      return minted.token;
    } catch (error) {
      if (this.entries.get(key) === pending) {
        this.entries = new Map(
          [...this.entries].filter(([other]) => other !== key),
        );
      }
      throw error;
    }
  }
}

/**
 * Talks to a person's Google Drive on their behalf: which token to use, where
 * the Recipes folder is, and the `.cook` files in it. It holds no state of its
 * own; the shared token cache is passed in.
 */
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
    return this.tokens.resolve(
      AccessTokenCache.keyFor(user.id, sealed),
      async () => this.mintAccessToken(user.id, sealed),
    );
  }

  /**
   * A fresh access token (and its lifetime) for the stored login `sealed`.
   *
   * Throws {@link DriveNotConnectedError} when there is no login, when Google
   * no longer accepts it (it is forgotten first, so the person is offered
   * "reconnect" everywhere instead of being stuck as "connected" with nothing
   * working), or when it can't be unsealed. That last case is NOT forgotten: it
   * means the key here is not the one the token was sealed with (a bad deploy,
   * a rotation), and wiping every stored login over a configuration slip could
   * not be undone by putting the key back. Anything else, like a network
   * failure, is rethrown untouched.
   */
  async mintAccessToken(
    userId: number,
    sealed: string | null,
  ): Promise<MintedToken> {
    if (!sealed) {
      throw new DriveNotConnectedError();
    }
    const refreshToken = await decryptSecret(
      sealed,
      this.secrets.tokenKey(),
    ).catch(() => {
      throw new DriveNotConnectedError();
    });
    try {
      return await this.refreshAccessToken({
        refreshToken,
        clientId: this.secrets.clientId(),
        clientSecret: this.secrets.clientSecret(),
      });
    } catch (error) {
      if (isAuthFailure(error)) {
        await this.accounts.clearRefreshToken(userId, sealed);
        throw new DriveNotConnectedError();
      }
      throw error;
    }
  }

  /**
   * Trade a stored refresh token for a new access token with Google. A
   * transport failure is rethrown unchanged so a passing error is not mistaken
   * for a revoked login; a real HTTP failure keeps its status and body in the
   * message so `isAuthFailure` can recognise a revoked one.
   */
  async refreshAccessToken(
    params: RefreshParams,
  ): Promise<AccessTokenResponse> {
    const result = await new GoogleOAuthClient({
      clientId: params.clientId,
      clientSecret: params.clientSecret,
    }).refreshAccessToken({ refreshToken: params.refreshToken });
    if (!result.ok) {
      if (result.status === undefined) {
        throw new Error(result.error);
      }
      throw new Error(
        result.status < 400
          ? 'Token refresh failed: unexpected response'
          : `Token refresh failed: ${result.status} ${result.raw}`,
      );
    }
    return result.value;
  }

  /**
   * Give a refresh token back to Google, ending chowdown's access to the
   * person's Drive on Google's side too. Throws if Google refuses; an
   * already-revoked token is an `invalid_token` refusal, which callers deleting
   * an account are free to ignore.
   */
  async revokeToken(refreshToken: string): Promise<void> {
    const result = await new GoogleOAuthClient({ clientId: '' }).revoke({
      token: refreshToken,
    });
    if (!result.ok) {
      throw new Error(`Token revocation failed: ${result.status}`);
    }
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
      await this.revokeToken(refreshToken);
    } catch (error) {
      logError({
        event: 'account.drive_login_revoke_failed',
        error: errorMessage(error),
      });
    }
  }
}
