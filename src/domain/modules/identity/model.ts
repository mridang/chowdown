/**
 * @packageDocumentation
 *
 * The vocabulary of sign-in: the names of the cookies and paths around it, the
 * claims a session carries, the shapes the service classes pass around and the
 * timings and limits of the leases and the clean-up. Everything here is a type
 * or a constant; the rules that use them are in `service.ts`, and the queries
 * in `repository.ts`.
 */

import { SCOPE_READ, SCOPE_WRITE } from '@/domain/pure/oauth/connected-apps';
import type {
  OAuthClientMetadata,
  OAuthInstance,
  OAuthProvider,
} from '@/lib/oauth';
import type { Database } from '@/lib/cloudflare';
import type { users } from './schema';

export { SESSION_COOKIE } from '@/domain/pure/http/extras';

/** A full row of the `users` table. */
export type User = typeof users.$inferSelect;

/** Name of the short-lived cookie holding the OAuth `state` value of a Drive round trip. */
export const STATE_COOKIE = 'chowdown_oauth_state';

/** Short-lived cookie holding the path to return to after a Drive round trip. */
export const RETURN_COOKIE = 'chowdown_return_to';

/** Where someone lands after signing in, unless they came from somewhere specific. */
export const LANDING_PATH = '/app';

/** Where someone lands when signing in failed, with a fixed flag rather than any detail. */
export const SIGN_IN_FAILED_PATH = '/?error=auth';

/**
 * The path Google sends the browser back to, for signing in and for connecting
 * Drive alike. It is the one path registered with Google, so both asks share it
 * and the callback tells them apart by the state it is given back.
 */
export const GOOGLE_CALLBACK_PATH = '/auth/callback';

/**
 * The asks a Google round trip can be for besides signing in (the label at the
 * front of the `state` value). Connecting Drive is the one this app has.
 */
export const EXTRA_PURPOSES: readonly string[] = ['drive'];

/**
 * Where a page sends a person whose session has been ended (they signed out
 * everywhere, or the account was deleted). The route clears the dead cookie
 * before going home; sending them straight home would find the cookie still
 * there, take it for a signed-in visit, and come back.
 */
export const ENDED_SESSION_PATH = '/auth/refresh';

/** The scopes the sign-in server hands out: `openid`, plus the two an assistant can hold on recipes. */
export const OAUTH_SCOPES: readonly string[] = [
  'openid',
  SCOPE_READ,
  SCOPE_WRITE,
];

/** Where Better Auth serves its endpoints. */
export const AUTH_BASE_PATH = '/api/auth';

/** How long a round trip to Google may take before it is abandoned, in seconds. */
export const STATE_TTL_SECONDS = 600;

/** The ask every app has: signing in. */
export const SIGN_IN_PURPOSE = 'signin';

/** The most a client metadata document may weigh. */
export const MAX_METADATA_BYTES = 65_536;

/** How long to wait for a client metadata document. */
export const METADATA_TIMEOUT_MS = 5000;

/** How long after a sync starts before another may (one minute). */
export const SYNC_INTERVAL_MS = 60_000;

/** How long one request may hold the embeddings backfill (two minutes). */
export const BACKFILL_LEASE_MS = 120_000;

/** The extra columns of the sign-in user: the link to the app's own row. */
export const USER_FIELDS = {
  appUserId: { type: 'number', required: false, input: false },
} as const;

/** The Better Auth instance of this app. */
export type AppAuth = OAuthInstance<typeof USER_FIELDS>;

/** What sign-in is set up with. */
export interface AppAuthOptions {
  /** The database the Better Auth and app tables live in. */
  readonly database: Database;
  /** The public origin of the site. */
  readonly baseUrl?: string;
  /** The secret that signs sessions. */
  readonly secret: string;
  /** Google's client registration. */
  readonly google: OAuthProvider;
  /** The fetch used for client metadata documents. */
  readonly fetcher?: typeof fetch;
}

/** A claim value: plain values only. */
type ClaimValue = string | number | boolean;

/** The claims a caller may add to a session. */
export interface ExtraClaims {
  readonly [claim: string]: ClaimValue | undefined;
}

/** The claims of a signed-in session. */
export interface SessionPayload extends ExtraClaims {
  /** `users.id` primary key. */
  readonly uid: number;
  /** The person's e-mail address. */
  readonly email: string;
  /** The Google display name, so the header can greet the person without a read. */
  readonly name?: string;
  /** The Google profile photo address. */
  readonly picture?: string;
  /**
   * The session epoch the person had when this was issued (`users.session_epoch`).
   * The session is honoured only while the database holds the same number,
   * which is how "sign out everywhere" ends a stolen or forgotten session.
   * Absent counts as epoch 0.
   */
  readonly ep?: number;
  /** Expiry as a Unix timestamp (seconds). */
  readonly exp: number;
}

/** A person who is signed in: the session claims and the person's row. */
export interface SignedIn {
  /** What the session says about the person. */
  readonly session: SessionPayload;
  /** The person's `users` row. */
  readonly user: User;
}

/**
 * Why a request is turned away: the status to answer with and the fields of the
 * RFC 9457 problem document that explains it. It is plain data so the domain
 * does not build web responses; the route that receives it does.
 */
export interface Refusal {
  /** 401 when nobody is signed in, 403 for a request from another site. */
  readonly status: 401 | 403;
  /** The problem type, a path under `/problems`. */
  readonly type: string;
  /** The short title. */
  readonly title: string;
  /** The explanation for the caller. */
  readonly detail: string;
}

/** Success carries the caller; failure carries the refusal to send back. */
export type Caller =
  | { readonly ok: true; readonly user: User }
  | { readonly ok: false; readonly refusal: Refusal };

/** What a Google round trip needs remembered. */
export interface FlowStart {
  /** The one-time `state` sent to Google. */
  readonly state: string;
  /** The safe site path to land on afterwards, if there is one. */
  readonly returnTo: string | undefined;
  /** Whether the site is served over https (cookies are then `Secure`). */
  readonly secure: boolean;
}

/** Whether a returning `state` can be trusted, and for which ask. */
export type StateCheck =
  /** It matches the cookie and names its purpose: carry on. */
  | { readonly ok: true; readonly purpose: string }
  /**
   * It does not: stop. `claimed` is the purpose its label says (never trusted,
   * only used to pick the wording of the error), if it has one.
   */
  | { readonly ok: false; readonly claimed: string | undefined };

/** The `fetchResource` function the OAuth server is given for client metadata documents. */
export type MetadataFetch = OAuthClientMetadata['fetchResource'];

/** What a sign-in brings back about a person. */
export interface ProfileInput {
  /** The person's e-mail address. */
  readonly email: string;
  /** The display name, if the provider gave one. */
  readonly name?: string;
  /** The profile photo address, if the provider gave one. */
  readonly picture?: string;
}

/**
 * The tables of the OAuth server, by the names Better Auth looks them up
 * under. The oauth module owns them, so the composition root hands them over.
 */
export type AuthTables = Readonly<Record<string, object>>;

/** What `upsert` saves for a Google account. */
export interface UpsertUserInput extends ProfileInput {
  /** The stable Google subject, the key of the row. */
  readonly google_sub: string;
  /** The sealed Drive refresh token, only when Google sent a new one. */
  readonly refresh_token_enc?: string;
}
