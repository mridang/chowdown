/**
 * @packageDocumentation
 *
 * The entry point of the Google Drive API client. It exports the
 * {@link DriveClient}, the {@link isDriveFileId} guard, and the Drive file models.
 */

export { DriveClient, isDriveFileId } from '@/domain/pure/drive/api/client';
export {
  DriveFileSchema,
  type DriveFile,
  DriveFileListResponseSchema,
  type DriveFileListResponse,
} from '@/domain/pure/drive/api/models';
