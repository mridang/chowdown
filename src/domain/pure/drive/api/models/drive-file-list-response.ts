/**
 * @packageDocumentation
 *
 * The Drive file entry and the listing page that holds it, as the Drive metadata
 * API returns them. Optional fields are absent when the request did not ask for
 * them through its `fields` parameter.
 */

import { z } from 'zod';

import type { ApiModel } from '@/domain/pure/client';

/**
 * One file in a Drive listing or an upload answer. `modifiedTime` and
 * `createdTime` are absent unless the request asked for them. @public
 */
export const DriveFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  modifiedTime: z.string().optional(),
  createdTime: z.string().optional(),
});
/** The inferred type of {@link DriveFileSchema}, with the API model brand. */
export type DriveFile = z.infer<typeof DriveFileSchema> & ApiModel;

/**
 * One page of a Drive file listing. `nextPageToken` is set when more pages
 * follow, and a missing `files` list counts as empty. @public
 */
export const DriveFileListResponseSchema = z.object({
  files: z.array(DriveFileSchema).optional(),
  nextPageToken: z.string().optional(),
});
/** The inferred type of {@link DriveFileListResponseSchema}, with the API model brand. */
export type DriveFileListResponse = z.infer<
  typeof DriveFileListResponseSchema
> &
  ApiModel;
