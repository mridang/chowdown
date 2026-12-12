/**
 * @packageDocumentation
 *
 * Small, framework-free web-security helpers: the same-origin (CSRF) check, the
 * one-time OAuth `state` value, and safe same-site return paths.
 */
export { isSameOriginPost } from '@/domain/modules/identity/csrf';
export {
  checkState,
  // eslint-disable-next-line unicorn/no-keyword-prefix -- newState is an exported name of the module's public surface, so it is not renamed
  newState,
  purposeOf,
  SIGN_IN_PURPOSE,
  STATE_TTL_SECONDS,
  type StateCheck,
} from '@/domain/modules/identity/oauth-state';
export { safeReturnPath } from '@/domain/modules/identity/return-to';
