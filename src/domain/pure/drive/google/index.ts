/**
 * @packageDocumentation
 *
 * The entry point of the Google OAuth client. It exports the
 * {@link GoogleOAuthClient}, the sign-in scopes, and the request and response models.
 */

export {
  GoogleOAuthClient,
  SIGN_IN_SCOPES,
} from '@/domain/pure/drive/google/client';
export type { GoogleOAuthCredentials } from '@/domain/pure/drive/google/client';
export type {
  ExchangeCodeRequest,
  TokenResponse,
  RefreshTokenRequest,
  AccessTokenResponse,
  GoogleUserResponse,
  RevokeTokenRequest,
  RevokeTokenResponse,
} from '@/domain/pure/drive/google/models';
export {
  ExchangeCodeRequestSchema,
  TokenResponseSchema,
  RefreshTokenRequestSchema,
  AccessTokenResponseSchema,
  GoogleUserResponseSchema,
  RevokeTokenRequestSchema,
  RevokeTokenResponseSchema,
} from '@/domain/pure/drive/google/models';
