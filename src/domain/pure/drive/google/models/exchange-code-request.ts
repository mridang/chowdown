/**
 * @packageDocumentation
 *
 * The inputs for trading an authorization code for tokens at Google's token
 * endpoint. The client adds the client id, the client secret, and the grant type
 * itself, so they are not part of this model.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/**
 * The authorization code from the callback, and the redirect URI it was issued
 * for. Google checks that the two match. @public
 */
export const ExchangeCodeRequestSchema = z.object({
  code: z.string(),
  redirectUri: z.string(),
});
/** The inferred type of {@link ExchangeCodeRequestSchema}, with the API model brand. */
export type ExchangeCodeRequest = z.infer<typeof ExchangeCodeRequestSchema> &
  ApiModel;
