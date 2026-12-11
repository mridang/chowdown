/**
 * @packageDocumentation
 *
 * What the OAuth server shares with the rest of the app: the discovery and
 * protected-resource documents, the scopes an assistant may ask for, how a
 * connected app is described, and the CORS and bearer helpers. The OAuth
 * protocol itself is Better Auth's (see `@/domain/auth/better-auth`).
 */
export {
  bearerToken,
  CORS_HEADERS,
  noStoreJson,
  preflight,
  withCors,
} from './http';
export {
  clientIdentity,
  type ClientIdentity,
  describeScopes,
  MAX_DISPLAY_NAME_LENGTH,
  NEUTRAL_CLIENT_NAME,
  sanitiseDisplayName,
} from './display';
export {
  isOurResource,
  isProtectedResourcePath,
  issuerOf,
  MCP_PATH,
  type ProtectedResourceMetadata,
  protectedResourceMetadata,
  RESOURCE_METADATA_PATH,
  resourceUri,
  wwwAuthenticate,
} from './metadata';
export {
  READ_ONLY_TEXT,
  RESOURCE_NAME,
  SCOPE_READ,
  SCOPE_TEXT,
  SCOPE_WRITE,
  SUPPORTED_SCOPES,
} from './model';
export type { ToolScopes } from './ports';
export {
  hasScope,
  isSupportedScope,
  normaliseScope,
  SCOPE_OFFLINE_ACCESS,
  type Scope,
  type ScopedMessage,
  scopeForMessage,
  scopeForTool,
} from './scopes';
export {
  logSecurityEvent,
  type SecurityEvent,
  type SecurityFields,
} from './security-log';
export { PURGE_PROBABILITY, shouldPurge, unitRandom } from './retention';
export { type Sweeps, sweepSometimes } from './sweep';
