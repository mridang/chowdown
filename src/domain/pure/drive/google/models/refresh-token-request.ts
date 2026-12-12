/**
 * @packageDocumentation
 *
 * The inputs for a refresh-token grant at Google's token endpoint. The client adds
 * the client id, the client secret, and the grant type itself.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/** The stored refresh token to trade for a new access token. @public */
export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string(),
});
/** The inferred type of {@link RefreshTokenRequestSchema}, with the API model brand. */
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema> &
  ApiModel;
