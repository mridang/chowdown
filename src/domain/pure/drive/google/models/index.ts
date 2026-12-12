/**
 * @packageDocumentation
 *
 * The Google OAuth request/response models: one Zod schema and its inferred
 * type per file. The schemas carry any per-field quirks so the client stays a
 * thin map of endpoint to typed result.
 */

export type { ExchangeCodeRequest } from '@/domain/pure/drive/google/models/exchange-code-request';
export { ExchangeCodeRequestSchema } from '@/domain/pure/drive/google/models/exchange-code-request';
export type { TokenResponse } from '@/domain/pure/drive/google/models/token-response';
export { TokenResponseSchema } from '@/domain/pure/drive/google/models/token-response';
export type { RefreshTokenRequest } from '@/domain/pure/drive/google/models/refresh-token-request';
export { RefreshTokenRequestSchema } from '@/domain/pure/drive/google/models/refresh-token-request';
export type { AccessTokenResponse } from '@/domain/pure/drive/google/models/access-token-response';
export { AccessTokenResponseSchema } from '@/domain/pure/drive/google/models/access-token-response';
export type { GoogleUserResponse } from '@/domain/pure/drive/google/models/google-user-response';
export { GoogleUserResponseSchema } from '@/domain/pure/drive/google/models/google-user-response';
export type { RevokeTokenRequest } from '@/domain/pure/drive/google/models/revoke-token-request';
export { RevokeTokenRequestSchema } from '@/domain/pure/drive/google/models/revoke-token-request';
export type { RevokeTokenResponse } from '@/domain/pure/drive/google/models/revoke-token-response';
export { RevokeTokenResponseSchema } from '@/domain/pure/drive/google/models/revoke-token-response';
