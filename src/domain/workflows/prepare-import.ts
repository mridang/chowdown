/**
 * @packageDocumentation
 *
 * Preparing a recipe import: take the planned units (one per link, one per
 * block of prose), fetch each link server-side and convert each unit to
 * Cooklang with our own converter, so the Cooklang format stays ours to govern.
 * Nothing is saved here; the result is a draft per unit, or a problem for a
 * unit that couldn't be fetched or converted, so one bad link never fails the
 * whole import. The drafts are tagged by the search module's tagger so
 * imported recipes arrive ready to filter by facet.
 */

import { withAuthor } from '@/domain/pure/recipe-import/author';
import { parseRecipe } from '@/domain/pure/cooklang';
import {
  fetchPage,
  PageFetchError,
} from '@/domain/pure/recipe-import/fetch-page';
import { MAX_IMPORT_UNITS } from '@/domain/pure/recipe-import/import-blob';
import { mapSequentially } from '@/domain/pure/async';
import { tagCookSourceBestEffort } from '@/domain/pure/search/tagging';
import {
  ConversionError,
  convertToCooklang,
  hasRecipeBody,
} from '@/domain/pure/recipe-import/to-cooklang';
import type { ImportItem } from '@/domain/modules/recipes/model';
import type { ImportUnit } from '@/domain/pure/recipe-import/import-blob';

/**
 * Why a unit failed, in a fixed vocabulary: `fetch failed (403)`, `timed out`,
 * `blocked`, `not a web page`, `unreachable`, `not a recipe`, `converter
 * unavailable`, or `unexpected error`. The words of whatever threw (a fetch
 * library, the model service) are for the logs, not for the person looking at
 * the result.
 */
function failureReason(error: unknown): string {
  if (error instanceof PageFetchError || error instanceof ConversionError) {
    return error.failure;
  }
  return 'unexpected error';
}

/** Convert one planned unit into an item, capturing any failure as `FAILED`. */
async function prepareUnit(
  unit: Readonly<ImportUnit>,
  env: CloudflareEnv,
): Promise<ImportItem> {
  const sourceUrl = unit.kind === 'url' ? unit.url : undefined;
  try {
    const page = unit.kind === 'url' ? await fetchPage(unit.url) : undefined;
    const converted =
      unit.kind === 'url'
        ? await convertToCooklang(page ?? '', env, { sourceUrl: unit.url })
        : await convertToCooklang(unit.text, env);
    const raw =
      page === undefined ? converted : await withAuthor(converted, page, env);
    if (!hasRecipeBody(raw)) {
      throw new ConversionError('not a recipe');
    }
    const cooklang = await tagCookSourceBestEffort(raw, 'Imported Recipe', env);
    return {
      title: parseRecipe(cooklang, 'Imported Recipe').title,
      status: 'DRAFT',
      cooklang,
      ...(sourceUrl ? { source_url: sourceUrl } : {}),
    };
  } catch (error) {
    const where = sourceUrl ?? 'pasted text';
    return {
      title: sourceUrl ?? 'Pasted recipe',
      status: 'FAILED',
      problem: `Couldn't import ${where}: ${failureReason(error)}. Paste the recipe text directly instead.`,
      ...(sourceUrl ? { source_url: sourceUrl } : {}),
    };
  }
}

/** Turns the planned units of an import into drafts. */
export class PrepareImport {
  /** @param env - the Worker environment, for the converter and the tagger */
  constructor(private readonly env: () => CloudflareEnv) {}

  /**
   * Prepare the planned units of an import, one after another (Workers AI has
   * tight concurrency limits, and an import is a deliberate, occasional
   * action). At most {@link MAX_IMPORT_UNITS} are prepared: callers refuse a
   * longer plan before getting here, and this is the second lock on the door,
   * since each unit costs a fetch and model calls.
   */
  async run(units: readonly ImportUnit[]): Promise<readonly ImportItem[]> {
    const env = this.env();
    return mapSequentially(units.slice(0, MAX_IMPORT_UNITS), async (unit) =>
      prepareUnit(unit, env),
    );
  }
}
