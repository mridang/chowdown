/**
 * @packageDocumentation
 *
 * The answer from Google's revocation endpoint. The body is empty, so the schema
 * has no fields.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/** The revocation answer, which Google sends with an empty body. @public */
export const RevokeTokenResponseSchema = z.object({});
/** The inferred type of {@link RevokeTokenResponseSchema}, with the API model brand. */
export type RevokeTokenResponse = z.infer<typeof RevokeTokenResponseSchema> &
  ApiModel;
