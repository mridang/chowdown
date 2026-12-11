/**
 * @packageDocumentation
 *
 * Favourites: the recipes a person has hearted, kept in D1 so a heart is
 * instant, and mirrored into the recipe's file in Drive as a
 * `>> favourite: true` marker. The in-tab store of toggles the views read is in
 * `store.ts`, imported by the views directly so no server code reaches the
 * browser.
 *
 * @example
 * ```ts
 * import { favourites } from '@/domain/facade/favourites';
 *
 * const hearted = await favourites().setAndTag(userId, fileId, true);
 * ```
 */

export { FavouriteService } from './service';
export { FavouriteRepository } from './repository';
export { favourites } from './schema';
export type { FavouriteFiles, FavouriteRuntime } from './ports';
export { FAVOURITE_KEY, hasFavouriteTag, withFavouriteTag } from './tag';
