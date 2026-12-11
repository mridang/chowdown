/**
 * @packageDocumentation
 *
 * The framework-tier session bindings: resolving the current user from the
 * person's Better Auth session, the sign-out guard, and the flow cookies a
 * Drive round trip leaves behind.
 */
export {
  getCurrentUser,
  getLiveSessionUid,
  getSession,
  getSessionUid,
  signedInFrom,
  type SignedIn,
} from '@/domain/session/auth/current-user';
export {
  finishFlow,
  startFlowCookies,
  type FlowStart,
} from '@/domain/session/auth/flow-cookies';
export {
  crossSiteRefusal,
  requireSignedIn,
  type Caller,
} from '@/domain/session/auth/guard';
