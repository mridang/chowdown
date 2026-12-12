/**
 * @packageDocumentation
 *
 * What this app's connector offers an assistant: the names of its two scopes
 * and what they allow in words, the name its protected resource goes by, and
 * which scopes it offers.
 */

/** May browse, search and view recipes. */
export const SCOPE_READ = 'recipes:read';
/** May change recipes, the user's settings and their notes (implies read). */
export const SCOPE_WRITE = 'recipes:write';

/** What each scope lets the app do, in plain words, for the approval screen. */
// eslint-disable-next-line tslop/no-known-value-widening -- scopes arrive as arbitrary strings, so callers index this table with a plain string
export const SCOPE_TEXT: Readonly<Record<string, string>> = {
  [SCOPE_READ]: 'See your recipes, search them and find similar ones',
  [SCOPE_WRITE]:
    'Add, edit, tag, favourite and annotate recipes, and change your settings',
};

/**
 * What a read-only connection may still do, in a few words, for the approval
 * screen's choice to allow less than the app asked for ("Read only: …, but
 * change nothing").
 */
export const READ_ONLY_TEXT = 'see and search recipes';

/** The name of the protected resource, in its RFC 9728 metadata. */
export const RESOURCE_NAME = 'Chowdown recipes';

/**
 * The scopes this app offers. A scope that is named above but left out here is
 * understood and never granted, so a call that needs it is refused: that is how
 * an app names a scope before it has a tool that needs one.
 */
export const SUPPORTED_SCOPES = [SCOPE_READ, SCOPE_WRITE] as const;

/** An approved application as the store holds it, before it is shaped for the wire. */
export interface StoredConnectedApp {
  /** The approval to revoke. */
  readonly grantId: string;
  /** The app's name, cleaned for showing. */
  readonly name: string;
  /** The most the app may do: the union of the scopes of its approvals. */
  readonly scope: readonly string[];
  /** How many separate approvals of the app there are. */
  readonly installs: number;
  /** The domain that published the app, or null for one that registered itself unverified. */
  readonly domain: string | null;
  /** The picture the app publishes for itself, or null when it has none. */
  readonly logoUri: string | null;
  /** When the person first connected the app. */
  readonly connectedAt: string;
  /** When the app last used its access, or null if it never has. */
  readonly lastUsedAt: string | null;
}
