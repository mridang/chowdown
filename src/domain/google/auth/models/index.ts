/**
 * @packageDocumentation
 *
 * The Google OAuth request/response models: one Zod schema and its inferred
 * type per file. The schemas carry any per-field quirks so the client stays a
 * thin map of endpoint to typed result.
 */

export type { ExchangeCodeRequest } from '@/domain/google/auth/models/exchange-code-request';
export { ExchangeCodeRequestSchema } from '@/domain/google/auth/models/exchange-code-request';
export type { TokenResponse } from '@/domain/google/auth/models/token-response';
export { TokenResponseSchema } from '@/domain/google/auth/models/token-response';
export type { RefreshTokenRequest } from '@/domain/google/auth/models/refresh-token-request';
export { RefreshTokenRequestSchema } from '@/domain/google/auth/models/refresh-token-request';
export type { AccessTokenResponse } from '@/domain/google/auth/models/access-token-response';
export { AccessTokenResponseSchema } from '@/domain/google/auth/models/access-token-response';
export type { GoogleUserResponse } from '@/domain/google/auth/models/google-user-response';
export { GoogleUserResponseSchema } from '@/domain/google/auth/models/google-user-response';
export type { RevokeTokenRequest } from '@/domain/google/auth/models/revoke-token-request';
export { RevokeTokenRequestSchema } from '@/domain/google/auth/models/revoke-token-request';
export type { RevokeTokenResponse } from '@/domain/google/auth/models/revoke-token-response';
export { RevokeTokenResponseSchema } from '@/domain/google/auth/models/revoke-token-response';
