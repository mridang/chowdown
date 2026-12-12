/**
 * @packageDocumentation
 *
 * What the recipes module needs from outside, as small interfaces it declares
 * itself. The composition root satisfies them from the Drive service.
 */

/** The recipe files in Drive, which stay the source of truth. */
export interface RecipeFiles {
  /** A file's text. */
  read(fileId: string, token: string): Promise<string>;
}
