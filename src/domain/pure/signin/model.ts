/**
 * @packageDocumentation
 *
 * The vocabulary the stateless sign-in helpers share: the Google callback and
 * OAuth server paths, the scopes assistants can ask for, the limits on a
 * connecting app's metadata document and the shapes of a refusal, a checked
 * state and the sign-in server. Everything here is a type or a constant.
 */

import { SCOPE_READ, SCOPE_WRITE } from '@/domain/pure/oauth/connected-apps';
import type {
  OAuthClientMetadata,
  OAuthInstance,
  OAuthProvider,
} from '@/lib/oauth';
import type { Database } from '@/lib/cloudflare';

/**
 * The path Google sends the browser back to, for signing in and for connecting
 * Drive alike. It is the one path registered with Google, so both asks share it
 * and the callback tells them apart by the state it is given back.
 */
export const GOOGLE_CALLBACK_PATH = '/auth/callback';

/** The scopes the sign-in server hands out: `openid`, plus the two an assistant can hold on recipes. */
export const OAUTH_SCOPES: readonly string[] = [
  'openid',
  SCOPE_READ,
  SCOPE_WRITE,
];

/** Where Better Auth serves its endpoints. */
export const AUTH_BASE_PATH = '/api/auth';

/** The most a client metadata document may weigh. */
export const MAX_METADATA_BYTES = 65_536;

/** How long to wait for a client metadata document. */
export const METADATA_TIMEOUT_MS = 5000;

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

/**
 * The tables of the OAuth server, by the names Better Auth looks them up
 * under. The oauth module owns them, so the composition root hands them over.
 */
export type AuthTables = Readonly<Record<string, object>>;

/**
 * Where a person's `users` row is claimed on first sign-in. The composition
 * root satisfies it with the identity module's repository.
 */
export interface ProfileClaimer {
  /**
   * Find or create the row for a person who just signed in.
   *
   * @param profile - the name, email and picture the provider returned
   * @returns the row's id
   */
  claim(
    profile: Readonly<{ email: string; name?: string; picture?: string }>,
  ): Promise<Readonly<{ id: number }>>;
}
