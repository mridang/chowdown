/**
 * @packageDocumentation
 *
 * The types of the recipes module that are not tied to one table: the draft an
 * import produces and the stored import that holds drafts.
 */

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
