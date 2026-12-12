/**
 * @packageDocumentation
 *
 * The vocabulary of the OAuth server's app-specific side: the two scopes and
 * what they allow in words, where the protected resource and its authorization
 * server live, how a connecting app's name is cleaned, and the shapes the
 * service classes pass around. Everything here is a type or a constant; the
 * rules that use them are in `service.ts`.
 */

import { SCOPE_READ, SCOPE_WRITE } from '@/domain/pure/oauth/connected-apps';

export { SCOPE_READ, SCOPE_WRITE } from '@/domain/pure/oauth/connected-apps';

/**
 * What each scope lets the app do, in plain words, for the approval screen.
 * Indexed with arbitrary strings, because scopes arrive as client input.
 */
// eslint-disable-next-line tslop/no-known-value-widening -- scopes arrive as arbitrary strings, so callers index this table with a plain string
export const SCOPE_TEXT: Readonly<Record<string, string>> = {
  [SCOPE_READ]: 'See your recipes, search them and find similar ones',
  [SCOPE_WRITE]:
    'Add, edit, tag, favourite and annotate recipes, and change your settings',
};

/**
 * What a read-only connection may still do, in a few words, for the approval
 * screen's choice to allow less than the app asked for ("Read only: ..., but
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

/**
 * The OpenID Connect scope that asks for a refresh token. Every grant here gets
 * one anyway, so the scope changes nothing; it is advertised in the
 * authorization server's metadata so clients that follow the MCP refresh-token
 * guidance can send it, and it is accepted and ignored. It is deliberately not
 * in {@link SUPPORTED_SCOPES} and never appears in a grant.
 */
export const SCOPE_OFFLINE_ACCESS = 'offline_access';

/** One of the two scopes, whether or not this app offers it. */
export type Scope = typeof SCOPE_READ | typeof SCOPE_WRITE;

/** A JSON-RPC message as far as scope checking cares. */
export interface ScopedMessage {
  /** The JSON-RPC method, such as `tools/call`. */
  readonly method?: string;
  /** The call's parameters; for `tools/call` they carry the tool's `name`. */
  readonly params?: Readonly<Record<string, unknown>>;
}

/** Path of the OAuth-protected MCP endpoint. */
export const MCP_PATH = '/mcp';

/** Well-known path of the protected resource metadata for the MCP endpoint. */
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`;

/** Where Better Auth serves the authorization server (its base path). */
export const AUTHORIZATION_SERVER_PATH = '/api/auth';

/** The RFC 9728 document for the MCP endpoint. */
export interface ProtectedResourceMetadata {
  /** The canonical URI of the MCP server. */
  readonly resource: string;
  /** The issuers that can authorize access to it. */
  readonly authorization_servers: readonly string[];
  /** The scopes it understands. */
  readonly scopes_supported: readonly string[];
  /** How a token is presented. */
  readonly bearer_methods_supported: readonly string[];
  /** A name for people. */
  readonly resource_name: string;
}

/** What to put in a `WWW-Authenticate` challenge besides the metadata address. */
export interface ChallengeOptions {
  /** The OAuth error code, such as `invalid_token`. */
  readonly error?: string;
  /** A human sentence about the error. */
  readonly description?: string;
  /** The scopes needed, space separated; every supported scope when absent. */
  readonly scope?: string;
}

/** The longest client name we show. */
export const MAX_DISPLAY_NAME_LENGTH = 100;

/** What the screen calls a client that gave no usable name. */
export const NEUTRAL_CLIENT_NAME = 'An unnamed app';

/**
 * What we know about who an app is. An app whose `client_id` is an https URL
 * is identified by the domain that hosts it (only the owner of a domain can
 * publish there). Any other app registered itself anonymously, so nothing
 * about it is verified.
 */
export type ClientIdentity =
  | { readonly kind: 'domain'; readonly domain: string }
  | { readonly kind: 'unverified' };

/** The things worth a log line, as `oauth.<what>`. */
export type SecurityEvent =
  /** A person approved an app (a grant now exists). */
  | 'oauth.grant_created'
  /** A person cancelled at the approval screen. */
  | 'oauth.consent_denied'
  /** An app was disconnected, by the person or because a token was replayed. */
  | 'oauth.grant_revoked'
  /** A spent refresh token came back too late: the grant was ended as probably stolen. */
  | 'oauth.refresh_reuse_detected'
  /** A spent refresh token was presented again inside the grace window and answered. */
  | 'oauth.refresh_grace_retry'
  /** A used authorization code was presented again: what it made was revoked. */
  | 'oauth.code_replay_detected'
  /** An OAuth endpoint answered 429. */
  | 'oauth.rate_limited'
  /** A request named a client we do not know. */
  | 'oauth.invalid_client'
  /** The person granted less than the app asked for. */
  | 'oauth.scope_narrowed';

/** The members an event may carry: identifiers and counts, never secrets. */
export type SecurityFields = Readonly<
  Record<string, string | number | boolean | null | undefined>
>;

/** Events that mean someone may be attacking, as opposed to ordinary activity. */
export const WARNING_EVENTS: ReadonlySet<SecurityEvent> =
  new Set<SecurityEvent>([
    'oauth.refresh_reuse_detected',
    'oauth.code_replay_detected',
    'oauth.rate_limited',
    'oauth.invalid_client',
  ]);

/** The share of requests that start the background clean-up. */
export const PURGE_PROBABILITY = 0.01;

/** The two sweeps a clean-up runs: stale OAuth rows, and idle rate-limit counters. */
export interface Sweeps {
  /** Delete stale OAuth rows. */
  readonly purgeOAuth: () => Promise<void>;
  /** Delete idle rate-limit counters. */
  readonly purgeRateLimits: () => Promise<void>;
}

/** Seconds in a day. */
const DAY = 24 * 60 * 60;

/** How long an expired token or assertion is kept before the sweep removes it. */
export const EXPIRED_ROW_GRACE_SECONDS = DAY;

/** How long an approval may sit unused before it ends (its tokens with it). */
export const IDLE_CONSENT_SECONDS = 180 * DAY;

/** How long a client nobody approved is kept before the sweep removes it. */
export const UNUSED_CLIENT_KEEP_SECONDS = 30 * DAY;

/** How long a rate-limit counter must sit idle before the background sweep removes it. */
export const IDLE_COUNTER_SECONDS = DAY;

/** An approved application as the person sees it in the app. */
export interface ConnectedApp {
  /** The approval to pass to `revokeConnectedApp`. */
  readonly grantId: string;
  /** The app's name, cleaned for showing. */
  readonly name: string;
  /** The most the app may do: the union of the scopes of its approvals. */
  readonly scope: readonly string[];
  /** How many separate approvals of the app there are. */
  readonly installs: number;
  /** The domain that published the app, or null for an app that registered itself unverified. */
  readonly domain: string | null;
  /** The picture the app publishes for itself, or null when it has none. */
  readonly logoUri: string | null;
  /** When the person first connected the app. */
  readonly connectedAt: string;
  /** When the app last used its access, or null if it never has. */
  readonly lastUsedAt: string | null;
}
