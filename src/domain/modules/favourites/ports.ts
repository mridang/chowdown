/**
 * @packageDocumentation
 *
 * What the favourites module needs from outside, as small interfaces it
 * declares itself. The composition root satisfies them from the Drive, identity
 * and recipe code.
 */

/** The recipe's file in Drive, where the favourite marker is mirrored. */
export interface FavouriteFiles {
  /**
   * A Drive access token for the person, or null when they have no Drive link
   * or the account has gone.
   */
  readonly accessToken: (userId: number) => Promise<string | null>;
  /** Read a file's text from Drive. */
  readonly read: (fileId: string, token: string) => Promise<string>;
  /** Overwrite a file's text in Drive. */
  readonly write: (
    fileId: string,
    source: string,
    token: string,
  ) => Promise<void>;
  /**
   * Refresh the cached copy of the recipe after its file changed, without
   * re-embedding it. Does nothing for a recipe that is not cached.
   */
  readonly refresh: (
    userId: number,
    fileId: string,
    source: string,
  ) => Promise<void>;
}

/** How work is ordered and run after the response. */
export interface FavouriteRuntime {
  /** Run a job after any earlier job for the same key, never alongside it. */
  readonly serialise: (key: string, job: () => Promise<void>) => Promise<void>;
  /** Run work after the response, without waiting for it. */
  readonly background: (work: Promise<unknown>) => void;
}
