/**
 * @packageDocumentation
 *
 * The Google OAuth request/response models: one Zod schema and its inferred
 * type per file. The schemas carry any per-field quirks so the client stays a
 * thin map of endpoint to typed result.
 */

export type { ExchangeCodeRequest } from '@/domain/modules/drive/google/models/exchange-code-request';
export { ExchangeCodeRequestSchema } from '@/domain/modules/drive/google/models/exchange-code-request';
export type { TokenResponse } from '@/domain/modules/drive/google/models/token-response';
export { TokenResponseSchema } from '@/domain/modules/drive/google/models/token-response';
export type { RefreshTokenRequest } from '@/domain/modules/drive/google/models/refresh-token-request';
export { RefreshTokenRequestSchema } from '@/domain/modules/drive/google/models/refresh-token-request';
export type { AccessTokenResponse } from '@/domain/modules/drive/google/models/access-token-response';
export { AccessTokenResponseSchema } from '@/domain/modules/drive/google/models/access-token-response';
export type { GoogleUserResponse } from '@/domain/modules/drive/google/models/google-user-response';
export { GoogleUserResponseSchema } from '@/domain/modules/drive/google/models/google-user-response';
export type { RevokeTokenRequest } from '@/domain/modules/drive/google/models/revoke-token-request';
export { RevokeTokenRequestSchema } from '@/domain/modules/drive/google/models/revoke-token-request';
export type { RevokeTokenResponse } from '@/domain/modules/drive/google/models/revoke-token-response';
export { RevokeTokenResponseSchema } from '@/domain/modules/drive/google/models/revoke-token-response';
