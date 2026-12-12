/**
 * @packageDocumentation
 *
 * The identity of the person behind an access token, as the OpenID userinfo
 * endpoint returns it. Only `sub` is always present. The other fields depend on
 * the scopes that were granted.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/**
 * Who the person is, from the OpenID userinfo endpoint. Only `sub` is always
 * there: a grant that carries just `openid` answers with nothing else. @public
 */
export const GoogleUserResponseSchema = z.object({
  sub: z.string(),
  email: z.string().optional(),
  name: z.string().optional(),
  picture: z.string().optional(),
});
/** The inferred type of {@link GoogleUserResponseSchema}, with the API model brand. */
export type GoogleUserResponse = z.infer<typeof GoogleUserResponseSchema> &
  ApiModel;
