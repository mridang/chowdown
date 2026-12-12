/**
 * @packageDocumentation
 *
 * The types of the favourites module: a heart as the table stores it.
 */

import type { favourites } from './schema';

/** One heart as stored: who hearted which recipe (by Drive file id) and when. */
export type Favourite = typeof favourites.$inferSelect;
