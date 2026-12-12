/**
 * @packageDocumentation
 *
 * How a connected assistant is shown on the connect page and returned by
 * `GET /api/users/self/connections`. It lives here, not in the oauth module,
 * because the connect page is a client component and the label and the address
 * are plain text rules with no state.
 */

/** Lets the app browse, search and view recipes. */
export const SCOPE_READ = 'recipes:read';

/** Lets the app change recipes, the user's settings and their notes. It implies read. */
export const SCOPE_WRITE = 'recipes:write';

/** An app the user has connected, as `GET /api/users/self/connections` returns it. */
export interface ConnectedApp {
  /** The approval a `DELETE` on the connection ends. */
  readonly id: string;
  /** The app's name, cleaned for showing. */
  readonly name: string;
  /** The most the app is allowed to do: the union of the scopes of its approvals. */
  readonly scopes: readonly string[];
  /** How many separate installs of the app are connected, each approved on its own. */
  readonly installs: number;
  /** The domain that published the app. It is absent for an app that registered itself without any check. */
  readonly domain?: string;
  /** The picture the app publishes for itself. It is absent for an app that has none or is unverified. */
  readonly logo_uri?: string;
  /** When the person first connected the app. */
  readonly connected_at: string;
  /** When the app last used its access. It is absent for an app never used. */
  readonly last_used_at?: string;
}

/** An approved application as the store holds it, before it is shaped for the wire. */
export interface StoredConnectedApp {
  /** The approval to revoke. */
  readonly grantId: string;
  /** The app's name, cleaned for showing. */
  readonly name: string;
  /** The most the app is allowed to do: the union of the scopes of its approvals. */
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

/**
 * Shape a stored connection for the wire: snake_case members, no `last_used_at`
 * for an app never used and no `domain` for an unverified one.
 *
 * @param app - the connection as the store holds it
 * @returns the wire form
 */
export function connectedAppResource(
  app: Readonly<StoredConnectedApp>,
): ConnectedApp {
  return {
    id: app.grantId,
    name: app.name,
    scopes: app.scope,
    installs: app.installs,
    ...(app.domain ? { domain: app.domain } : {}),
    ...(app.logoUri ? { logo_uri: app.logoUri } : {}),
    connected_at: app.connectedAt,
    ...(app.lastUsedAt ? { last_used_at: app.lastUsedAt } : {}),
  };
}

/**
 * The address an assistant connects to, for the site served at `origin`.
 *
 * @param origin - the site's origin, with or without trailing slashes
 * @returns the MCP endpoint's address
 */
export function mcpUrl(origin: string): string {
  const chars = Array.from(origin);
  const kept = chars.slice(0, chars.findLastIndex((char) => char !== '/') + 1);
  return `${kept.join('')}/mcp`;
}

/**
 * Describes in plain words what an app is allowed to do. The write scope means
 * it can change things. An app connected more than once says so, as in "Can edit
 * (2 installs)". The scopes shown are the widest of any install, and disconnecting
 * ends all of them.
 *
 * @param scopes - the scopes the app holds
 * @param installs - how many installs of the app there are
 * @returns the label
 */
export function accessLabel(scopes: readonly string[], installs = 1): string {
  const access = scopes.includes(SCOPE_WRITE) ? 'Can edit' : 'Read only';
  return installs > 1 ? `${access} (${installs} installs)` : access;
}
