/**
 * @packageDocumentation
 *
 * The token to hand to Google's revocation endpoint. It can be a refresh token or
 * an access token.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/** A token to revoke. Revoking a refresh token also revokes the access tokens minted from it. @public */
export const RevokeTokenRequestSchema = z.object({
  token: z.string(),
});
/** The inferred type of {@link RevokeTokenRequestSchema}, with the API model brand. */
export type RevokeTokenRequest = z.infer<typeof RevokeTokenRequestSchema> &
  ApiModel;
