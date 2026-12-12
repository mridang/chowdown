/**
 * @packageDocumentation
 *
 * What is this app's own in the OAuth server: the two scopes an assistant may
 * ask for and what each call needs, how a connecting app is described to the
 * person approving it, the discovery documents and the `WWW-Authenticate`
 * challenge, the security log, and the schedule of the background clean-up.
 * The protocol itself is Better Auth's (see the identity module). The classes
 * hold no state, so build one where it is needed.
 *
 * @example
 * ```ts
 * import { ResourceMetadata, ScopePolicy } from '@/domain/modules/oauth';
 *
 * const needed = new ScopePolicy().forMessage(message, tools);
 * const challenge = new ResourceMetadata().wwwAuthenticate(origin, {
 *   scope: needed,
 * });
 * ```
 */

export {
  ClientDescriber,
  PurgeSchedule,
  ResourceMetadata,
  ScopePolicy,
  SecurityLog,
} from './service';
export { ConnectionRepository } from './repository';
export {
  AUTHORIZATION_SERVER_PATH,
  EXPIRED_ROW_GRACE_SECONDS,
  IDLE_CONSENT_SECONDS,
  IDLE_COUNTER_SECONDS,
  UNUSED_CLIENT_KEEP_SECONDS,
  MAX_DISPLAY_NAME_LENGTH,
  MCP_PATH,
  NEUTRAL_CLIENT_NAME,
  PURGE_PROBABILITY,
  READ_ONLY_TEXT,
  RESOURCE_METADATA_PATH,
  RESOURCE_NAME,
  SCOPE_OFFLINE_ACCESS,
  SCOPE_READ,
  SCOPE_TEXT,
  SCOPE_WRITE,
  SUPPORTED_SCOPES,
  type ChallengeOptions,
  type ClientIdentity,
  type ConnectedApp,
  type ProtectedResourceMetadata,
  type Scope,
  type ScopedMessage,
  type SecurityEvent,
  type SecurityFields,
  type Sweeps,
} from './model';
export type { ConnectionOwners, ToolScopes } from './ports';
