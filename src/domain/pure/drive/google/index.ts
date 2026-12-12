/**
 * @packageDocumentation
 *
 * Public surface of the Google OAuth client package: the
 * {@link GoogleOAuthClient} and its request/response models.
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
