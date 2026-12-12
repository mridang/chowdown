/**
 * @packageDocumentation
 *
 * The vocabulary of sign-in: the names of the cookies and paths around it, the
 * claims a session carries, the shapes the service classes pass around and the
 * timings and limits of the leases and the clean-up. Everything here is a type
 * or a constant; the rules that use them are in `service.ts`, and the queries
 * in `repository.ts`.
 */

import type { users } from './schema';
import type { Refusal } from '@/domain/pure/signin';

export { SESSION_COOKIE } from '@/domain/pure/http/extras';
export {
  AUTH_BASE_PATH,
  GOOGLE_CALLBACK_PATH,
  MAX_METADATA_BYTES,
  METADATA_TIMEOUT_MS,
  OAUTH_SCOPES,
  USER_FIELDS,
  type AppAuth,
  type AppAuthOptions,
  type AuthTables,
  type MetadataFetch,
  type Refusal,
  type StateCheck,
} from '@/domain/pure/signin';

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

/** How long a round trip to Google may take before it is abandoned, in seconds. */
export const STATE_TTL_SECONDS = 600;

/** The ask every app has: signing in. */
export const SIGN_IN_PURPOSE = 'signin';

/** How long after a sync starts before another may (one minute). */
export const SYNC_INTERVAL_MS = 60_000;

/** How long one request may hold the embeddings backfill (two minutes). */
export const BACKFILL_LEASE_MS = 120_000;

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

/** What a sign-in brings back about a person. */
export interface ProfileInput {
  /** The person's e-mail address. */
  readonly email: string;
  /** The display name, if the provider gave one. */
  readonly name?: string;
  /** The profile photo address, if the provider gave one. */
  readonly picture?: string;
}

/** What `upsert` saves for a Google account. */
export interface UpsertUserInput extends ProfileInput {
  /** The stable Google subject, the key of the row. */
  readonly google_sub: string;
  /** The sealed Drive refresh token, only when Google sent a new one. */
  readonly refresh_token_enc?: string;
}
