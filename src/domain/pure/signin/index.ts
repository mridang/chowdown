/**
 * @packageDocumentation
 *
 * The stateless parts of sign-in: {@link RequestGuard} refuses cross-site
 * posts, {@link SignInFlow} holds the state, return path and cookies of a Google
 * round trip, and {@link AppAuthFactory} builds the app's sign-in server.
 *
 * @example
 * ```ts
 * import { RequestGuard, SignInFlow } from '@/domain/pure/signin';
 *
 * const refusal = new RequestGuard().crossSiteRefusal(request);
 * const state = new SignInFlow().freshState('signin');
 * ```
 */

export { AppAuthFactory } from './auth-factory';
export { RequestGuard } from './guard';
export { SignInFlow } from './flow';
export {
  AUTH_BASE_PATH,
  GOOGLE_CALLBACK_PATH,
  MAX_METADATA_BYTES,
  METADATA_TIMEOUT_MS,
  OAUTH_SCOPES,
  USER_FIELDS,
  type ProfileClaimer,
  type AppAuth,
  type AppAuthOptions,
  type AuthTables,
  type MetadataFetch,
  type Refusal,
  type StateCheck,
} from './model';
