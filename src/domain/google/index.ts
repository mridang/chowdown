/**
 * @packageDocumentation
 *
 * Public surface of the lib/google vendor group: the Google OAuth client package.
 */
export {
  GoogleOAuthClient,
  SIGN_IN_SCOPES,
} from '@/domain/modules/drive/google';
export type { GoogleOAuthCredentials } from '@/domain/modules/drive/google';
export type {
  ExchangeCodeRequest,
  TokenResponse,
  RefreshTokenRequest,
  AccessTokenResponse,
  GoogleUserResponse,
  RevokeTokenRequest,
  RevokeTokenResponse,
} from '@/domain/modules/drive/google';
export {
  ExchangeCodeRequestSchema,
  TokenResponseSchema,
  RefreshTokenRequestSchema,
  AccessTokenResponseSchema,
  GoogleUserResponseSchema,
  RevokeTokenRequestSchema,
  RevokeTokenResponseSchema,
} from '@/domain/modules/drive/google';
