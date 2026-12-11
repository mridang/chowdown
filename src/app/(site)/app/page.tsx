import { cookies } from 'next/headers';
import Link from 'next/link';

import { EmptyCollection } from '@/components/recipes/empty-collection';
import {
  DriveConnectNotice,
  DriveConnectPanel,
  DriveUnreachable,
} from '@/components/site/drive-connect';
import { FavouritesLink } from '@/components/recipes/favourites-link';
import { FilterDrawer } from '@/components/recipes/filter-drawer';
import { FilterPanel } from '@/components/recipes/filter-panel';
import { parseListView, VIEW_COOKIE } from '@/components/recipes/list-view';
import { RecipeCard, RecipeGrid } from '@/components/recipes/recipe-card';
import { RecipeRow, RecipeRows } from '@/components/recipes/recipe-row';
import {
  activeFilters,
  buildFacets,
  hrefFor,
  matches,
  moreHref,
  parseQuery,
  SORTS,
  sortRecipes,
} from '@/components/recipes/search-query';
import { STICKY_SIDEBAR_CLASS } from '@/components/site/header-height';
import { SortSelect } from '@/components/recipes/sort-select';
import { ViewToggle } from '@/components/recipes/view-toggle';
import { buttonClass, ButtonLink } from '@/components/ui/button';
import { FilterChip } from '@/components/ui/chip';
import { LiveSearchField } from '@/components/ui/live-search-field';
import { EmptyState } from '@/components/ui/empty-state';
import { Container } from '@/components/ui/layout';
import { PageHeader } from '@/components/ui/page-header';
import { driveAttemptOf } from '@/domain/auth/drive-access';
import { countOf } from '@/domain/format';
import { toCardRecipe } from '@/domain/recipe/card-data';
import { loadCollection } from '@/domain/recipe/load-collection';
import type { RawParams } from '@/components/recipes/search-query';
import type { ReactElement } from 'react';
import type { Metadata } from 'next';

/** How many cards are likely on screen at first, and so load their photos eagerly. */
const ABOVE_THE_FOLD = 3;

/** The tab title and description of the recipe list. */
export const metadata: Metadata = {
  title: 'Your recipes',
  description:
    'Search, filter and sort every recipe in your own Google Drive collection.',
};

/**
 * The recipe list — a Server Component. It reads the user's cached recipes
 * (keeping the cache fresh from Drive behind the scenes), then filters, sorts
 * and pages them on the server from the URL's query string, so every filter,
 * sort and "Show more" is a plain link. Collapsible filters sit beside the grid
 * on desktop and open from a button in a drawer on phones.
 */
export default async function AppPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<RawParams>;
}>): Promise<ReactElement> {
  const { recipes: rows, favouriteIds, drive } = await loadCollection();
  const params = await searchParams;
  // `?drive=denied|error` is where a failed attempt to connect Drive lands.
  const attempt = driveAttemptOf(params['drive']);
  const hearted = new Set(favouriteIds);
  const recipes = rows.map((row) =>
    toCardRecipe(row, hearted.has(row.drive_file_id)),
  );

  const cookieStore = await cookies();
  const view = parseListView(cookieStore.get(VIEW_COOKIE)?.value);
  const query = parseQuery(params);
  const facets = buildFacets(recipes, query);
  const found = sortRecipes(
    recipes.filter((r) => matches(r, query)),
    query.sort,
  );
  const shown = found.slice(0, query.limit);
  const chips = activeFilters(query);
  // Counted from the recipes that still exist, in case a favourite outlived its file.
  const serverFavourites = recipes.filter((r) => r.favourite).map((r) => r.id);

  const emptyNotice = drive.connected ? (
    <EmptyCollection />
  ) : (
    <DriveConnectPanel reconnect={drive.reconnect} attempt={attempt} />
  );

  const favouritesLink = (
    <FavouritesLink
      href={hrefFor({ ...query, favourites: !query.favourites })}
      active={query.favourites}
      serverIds={serverFavourites}
    />
  );

  return (
    <>
      <PageHeader eyebrow="Your collection" title="Recipes">
        <form action="/app" role="search" className="mt-6 max-w-2xl">
          {/* Searching keeps the filters and order already chosen. */}
          {query.favourites ? (
            <input type="hidden" name="fav" value="1" />
          ) : null}
          {query.sort === 'title' ? null : (
            <input type="hidden" name="sort" value={query.sort} />
          )}
          {Object.entries(query.selected).map(([key, values]) =>
            values.length > 0 ? (
              <input
                key={key}
                type="hidden"
                name={key}
                value={values.join(',')}
              />
            ) : null,
          )}
          <LiveSearchField
            size="lg"
            resets={['limit']}
            placeholder="Search recipes, sites or tags"
            aria-label="Search recipes"
          />
        </form>
      </PageHeader>

      {recipes.length === 0 ? (
        <Container className="py-10">
          {drive.unreachable ? <DriveUnreachable /> : emptyNotice}
        </Container>
      ) : (
        <>
          {drive.connected ? null : (
            <Container className="pt-8">
              <DriveConnectNotice
                reconnect={drive.reconnect}
                attempt={attempt}
              />
            </Container>
          )}
          <Container className="grid grid-cols-1 gap-6 py-8 md:grid-cols-[16rem_minmax(0,1fr)] md:gap-10 md:py-10 lg:gap-12">
            <aside
              aria-label="Filters"
              className={`hidden ${STICKY_SIDEBAR_CLASS} md:block md:self-start md:overflow-y-auto md:pr-1`}
            >
              <div className="mb-4">{favouritesLink}</div>
              <FilterPanel facets={facets} />
            </aside>

            <FilterDrawer activeCount={chips.length}>
              <div className="mb-4">{favouritesLink}</div>
              <FilterPanel facets={facets} />
            </FilterDrawer>

            <section aria-label="Results" className="min-w-0">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <p className="text-sm text-subtle" aria-live="polite">
                    {countOf(found.length, 'recipe')}
                  </p>
                  {chips.map((chip) => (
                    <FilterChip key={chip.href} href={chip.href}>
                      {chip.label}
                    </FilterChip>
                  ))}
                  {chips.length > 0 || query.q ? (
                    <Link
                      href="/app"
                      className="inline-flex h-8 items-center px-1 text-sm font-medium underline underline-offset-4"
                    >
                      Clear all
                    </Link>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <SortSelect
                    value={query.sort}
                    options={SORTS.map(([value, label]) => ({
                      value,
                      label,
                      href: hrefFor({ ...query, sort: value }),
                    }))}
                  />
                  <ViewToggle value={view} />
                </div>
              </div>

              {shown.length > 0 && view === 'list' ? (
                <RecipeRows>
                  {shown.map((recipe, index) => (
                    <RecipeRow
                      key={recipe.id}
                      recipe={recipe}
                      live
                      headingLevel="h2"
                      priority={index < ABOVE_THE_FOLD}
                    />
                  ))}
                </RecipeRows>
              ) : null}
              {shown.length > 0 && view !== 'list' ? (
                <RecipeGrid>
                  {shown.map((recipe, index) => (
                    <RecipeCard
                      key={recipe.id}
                      recipe={recipe}
                      live
                      headingLevel="h2"
                      priority={index < ABOVE_THE_FOLD}
                    />
                  ))}
                </RecipeGrid>
              ) : null}
              {shown.length === 0 ? (
                <EmptyState
                  title="Nothing matches those filters"
                  actions={
                    <ButtonLink href="/app" variant="outline">
                      Clear all filters
                    </ButtonLink>
                  }
                >
                  <p className="mt-2 text-muted">
                    Try removing one, or start over.
                  </p>
                </EmptyState>
              ) : null}

              {found.length > shown.length ? (
                <div className="mt-10 flex justify-center">
                  <Link
                    href={moreHref(query)}
                    scroll={false}
                    className={buttonClass({ variant: 'outline', size: 'lg' })}
                  >
                    Show more ({found.length - shown.length} left)
                  </Link>
                </div>
              ) : null}
            </section>
          </Container>
        </>
      )}
    </>
  );
}
