/**
 * @packageDocumentation
 *
 * Public surface of the lib/google vendor group: the Google OAuth client package.
 */
export { GoogleOAuthClient, SIGN_IN_SCOPES } from '@/domain/google/auth';
export type { GoogleOAuthCredentials } from '@/domain/google/auth';
export type {
  ExchangeCodeRequest,
  TokenResponse,
  RefreshTokenRequest,
  AccessTokenResponse,
  GoogleUserResponse,
  RevokeTokenRequest,
  RevokeTokenResponse,
} from '@/domain/google/auth';
export {
  ExchangeCodeRequestSchema,
  TokenResponseSchema,
  RefreshTokenRequestSchema,
  AccessTokenResponseSchema,
  GoogleUserResponseSchema,
  RevokeTokenRequestSchema,
  RevokeTokenResponseSchema,
} from '@/domain/google/auth';
