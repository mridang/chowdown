/**
 * @packageDocumentation
 *
 * The answer that Google's token endpoint gives to a refresh-token grant. The
 * schema covers only the new access token and how long it lasts.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/**
 * A new access token and its lifetime in seconds, as Google returns it after a
 * refresh-token grant. @public
 */
export const AccessTokenResponseSchema = z.object({
  access_token: z.string(),
  expires_in: z.number(),
});
/** The inferred type of {@link AccessTokenResponseSchema}, with the API model brand. */
export type AccessTokenResponse = z.infer<typeof AccessTokenResponseSchema> &
  ApiModel;
