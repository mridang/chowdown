/**
 * @packageDocumentation
 *
 * The framework-tier auth bindings: resolving the current user, reading and
 * writing the session cookie and the OAuth flow cookies, the sign-out guard,
 * and the GoogleAuthKit that composes a Google sign-in.
 */
export {
  getCurrentUser,
  getLiveSessionUid,
  getSession,
  getSessionUid,
} from '@/domain/session/auth/current-user';
export { setSessionCookie } from '@/domain/session/auth/session-cookie';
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
export {
  GoogleAuthKit,
  type GoogleAuthKitConfig,
} from '@/domain/session/auth/google-auth-kit';
