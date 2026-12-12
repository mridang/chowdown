/**
 * @packageDocumentation
 *
 * Accounts, sessions and the sign-in and OAuth servers: who a request is from,
 * the signed session and flow cookies, the checks that keep sign-in safe
 * (same-origin posts, OAuth state, return paths), and the people's `users` rows.
 *
 * @example
 * ```ts
 * import { getCurrentUser, requireSignedIn } from '@/domain/modules/identity';
 *
 * const caller = await requireSignedIn(request);
 * ```
 */

export { createAppAuth, type AppAuth } from './better-auth';
export { IdentityService, type SignedIn } from './service';
export { UserRepository } from './repository';
export { ConnectionRepository } from './connections';
export type { ConnectionNaming, RequestPlatform } from './ports';
export { finishFlow, startFlowCookies, type FlowStart } from './flow-cookies';
export { crossSiteRefusal, type Caller } from './guard';
export { isSameOriginPost } from './csrf';
export {
  checkState,
  // eslint-disable-next-line unicorn/no-keyword-prefix -- newState is an exported name of the module's public surface, so it is not renamed
  newState,
  purposeOf,
  SIGN_IN_PURPOSE,
  STATE_TTL_SECONDS,
  type StateCheck,
} from './oauth-state';
export { safeReturnPath } from './return-to';
