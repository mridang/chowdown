/**
 * @packageDocumentation
 *
 * The vocabulary of the recipes module: the cached recipe row and the slices of
 * it that a sync or an embedding run reads, the draft an import produces, the
 * stored import that holds drafts, the Drive file the cache tracks, and how
 * long imports are kept.
 */

import type { recipes } from './schema';

/** A full row of the recipe cache. */
export type Recipe = typeof recipes.$inferSelect;

/** What a Drive sync needs to know about each cached recipe, without its text. */
export type SyncRecipeRow = Pick<
  Recipe,
  'drive_file_id' | 'modified_time' | 'tags' | 'last_opened_at'
>;

/** What embedding a recipe needs. */
export type UnembeddedRecipe = Pick<
  Recipe,
  'drive_file_id' | 'name' | 'source' | 'modified_time'
>;

/** What the repository takes to write one cached recipe. */
export interface NewRecipe {
  readonly user_id: number;
  readonly drive_file_id: string;
  readonly name: string;
  readonly title?: string | null;
  readonly source: string;
  readonly modified_time?: string | null;
  readonly parse_error?: string | null;
  /** Curated taxonomy tags as a JSON string (`{ facet: string[] }`). */
  readonly tags?: string | null;
  /**
   * When the recipe was added, for a recipe first seen in the cache now: the
   * Drive file's creation time, so a file that has been in Drive for years does
   * not look new. Used only on first insert; defaults to now.
   */
  readonly added_at?: string | null;
}

/** How long a draft import is kept, in days. Drafts are throwaway: a person reviews them within minutes. */
export const IMPORT_RETENTION_DAYS = 7;

/** The most imports one person keeps; saving another drops the oldest. */
export const MAX_IMPORTS_PER_USER = 20;

/** One prepared unit of an import. */
export interface ImportItem {
  /** The page it came from, for links. */
  readonly source_url?: string;
  /** Suggested name (the parsed title), or the link/label when it failed. */
  readonly title: string;
  readonly status: 'DRAFT' | 'FAILED';
  /** The generated Cooklang, editable before it is saved as a recipe. */
  readonly cooklang?: string;
  /** Why it failed, for a failed item. */
  readonly problem?: string;
}

/** An import as stored. */
export interface RecipeImport {
  readonly id: string;
  readonly status: 'COMPLETED';
  readonly created_at: string;
  readonly items: readonly ImportItem[];
}

/** An import as a list shows it: no drafts, just how many there are. */
export interface RecipeImportListing {
  readonly id: string;
  readonly status: 'COMPLETED';
  readonly created_at: string;
  readonly item_count: number;
}

/** A recipe file in Drive, as far as the cache needs to know it. */
export interface RecipeFile {
  readonly id: string;
  readonly name: string;
  /** When Drive last saw the file change. */
  readonly modifiedTime?: string;
  /** When the file was created in Drive. */
  readonly createdTime?: string;
}
