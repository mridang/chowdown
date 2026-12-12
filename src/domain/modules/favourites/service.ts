/**
 * @packageDocumentation
 *
 * Hearting a recipe, end to end. The favourites table in D1 is what the UI
 * reads, so it is written first and the caller gets an answer straight away. A
 * `>> favourite: true` marker is then mirrored into the recipe's `.cook` file in
 * the background (it needs a Google token and a Drive write, so it must never
 * make a heart wait), which keeps the favourite attached to the recipe in Drive.
 */

import { withFavouriteTag } from '@/domain/pure/recipe/favourite-tag';
import type { FavouriteRepository } from './repository';
import type { FavouriteFiles, FavouriteRuntime } from './ports';

/**
 * Hearts for the people who use the app: the table is written first, and the
 * marker in the recipe's file follows in the background. Without a Drive link
 * the heart lives in the app only; the marker is added once the person has
 * connected Drive and hearts the recipe again.
 */
export class FavouriteService {
  /**
   * @param repository - the favourites table
   * @param files - the recipe files in Drive
   * @param runtime - ordering and background work
   */
  constructor(
    private readonly repository: FavouriteRepository,
    private readonly files: FavouriteFiles,
    private readonly runtime: FavouriteRuntime,
  ) {}

  /** Whether the user has hearted a given recipe (reads the table only). */
  async isFavourite(userId: number, driveFileId: string): Promise<boolean> {
    return this.repository.isFavourite(userId, driveFileId);
  }

  /** The Drive file ids the user has hearted. */
  async listIds(userId: number): Promise<readonly string[]> {
    return this.repository.listIds(userId);
  }

  /**
   * Add or remove a heart in the table only, touching no file. Idempotent.
   * Returns the resulting state.
   */
  async set(
    userId: number,
    driveFileId: string,
    on: boolean,
  ): Promise<boolean> {
    return this.repository.set(userId, driveFileId, on);
  }

  /**
   * Heart or un-heart a recipe. Returns as soon as the table is updated; the
   * file marker follows in the background, one update per recipe at a time.
   * Idempotent.
   */
  async setAndTag(
    userId: number,
    driveFileId: string,
    on: boolean,
  ): Promise<boolean> {
    const state = await this.repository.set(userId, driveFileId, on);
    this.runtime.background(
      this.runtime.serialise(`${userId}:${driveFileId}`, async () =>
        this.writeTag(userId, driveFileId),
      ),
    );
    return state;
  }

  /**
   * Mirror the heart's CURRENT state into the recipe's file and refresh the
   * cache. The state is read from the table when the job runs, not taken from
   * the request that queued it: with quick on/off/on clicks the jobs may run
   * late, and whichever runs last must write what the person last chose.
   * Public so the background job can be run directly; callers use `setAndTag`.
   */
  async writeTag(userId: number, driveFileId: string): Promise<void> {
    const token = await this.files.accessToken(userId);
    if (token === null) {
      return;
    }
    const on = await this.repository.isFavourite(userId, driveFileId);
    const original = await this.files.read(driveFileId, token);
    const updated = withFavouriteTag(original, on);
    if (updated === original) {
      return;
    }
    await this.files.write(driveFileId, updated, token);
    await this.files.refresh(userId, driveFileId, updated);
  }
}
