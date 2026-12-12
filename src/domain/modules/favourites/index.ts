/**
 * @packageDocumentation
 *
 * Favourites: the recipes a person has hearted, kept in D1 so a heart is
 * instant, and mirrored into the recipe's file in Drive as a
 * `>> favourite: true` marker. The in-tab store of toggles that the views read
 * is `favourite-store.ts` in the recipe views, so no server code reaches the
 * browser; the marker helpers are in `@/domain/pure/recipe/favourite-tag`.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * const hearted = await services().favourites.setAndTag(userId, fileId, true);
 * const ids = await services().favourites.listIds(userId);
 * ```
 */

export { FavouriteService } from './service';
export { FavouriteRepository } from './repository';
export { favourites } from './schema';
export type { Favourite } from './model';
export type { FavouriteFiles, FavouriteRuntime } from './ports';
