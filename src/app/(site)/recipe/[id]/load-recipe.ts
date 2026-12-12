/**
 * @packageDocumentation
 *
 * The recipe page's data, loaded once per request. The page body and
 * `generateMetadata` both ask for it, and wrapping the workflow in React's
 * `cache()` makes them share one result (and so one D1 round trip) instead of
 * each reading the recipe.
 */

import { cache } from 'react';

import { services } from '@/domain/services';

/** The data of one recipe's page, shared by everything rendering it. */
export const loadRecipe = cache(async (id: string) =>
  services().workflows.loadRecipe.run(id),
);
