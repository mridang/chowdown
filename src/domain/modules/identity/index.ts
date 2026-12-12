/**
 * @packageDocumentation
 *
 * Accounts, sessions and the sign-in and OAuth servers: who a request is from,
 * the checks that keep sign-in safe (same-origin posts, OAuth `state`, return
 * paths), the cookies of a Google round trip, the people's `users` rows and the
 * apps they have connected. {@link IdentityService} is the entry point; it
 * carries the repositories and the stateless helpers as members.
 *
 * @example
 * ```ts
 * import { IdentityService } from '@/domain/modules/identity';
 *
 * const identity: IdentityService = services().identity;
 * const caller = await identity.requireSignedIn(request);
 * if (caller.ok) {
 *   await identity.users.setUnits(caller.user.id, 'metric');
 * }
 * const to = identity.flow.safeReturnPath(url.searchParams.get('returnTo'));
 * ```
 */

export {
  AppAuthFactory,
  IdentityService,
  RequestGuard,
  SignInFlow,
} from './service';
export { ConnectionRepository, UserRepository } from './repository';
export {
  AUTH_BASE_PATH,
  BACKFILL_LEASE_MS,
  ENDED_SESSION_PATH,
  EXPIRED_ROW_GRACE_SECONDS,
  EXTRA_PURPOSES,
  GOOGLE_CALLBACK_PATH,
  IDLE_CONSENT_SECONDS,
  IDLE_COUNTER_SECONDS,
  LANDING_PATH,
  MAX_METADATA_BYTES,
  METADATA_TIMEOUT_MS,
  OAUTH_SCOPES,
  RETURN_COOKIE,
  SESSION_COOKIE,
  SIGN_IN_FAILED_PATH,
  SIGN_IN_PURPOSE,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
  SYNC_INTERVAL_MS,
  UNUSED_CLIENT_KEEP_SECONDS,
  USER_FIELDS,
  type AppAuth,
  type AppAuthOptions,
  type Caller,
  type ConnectedApp,
  type ExtraClaims,
  type FlowStart,
  type MetadataFetch,
  type ProfileInput,
  type Refusal,
  type SessionPayload,
  type SignedIn,
  type StateCheck,
  type Sweeps,
  type UpsertUserInput,
  type User,
} from './model';
export type { ConnectionNaming, RequestPlatform } from './ports';
