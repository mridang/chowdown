/**
 * @packageDocumentation
 *
 * Public surface of the Google Drive client package: the {@link DriveClient},
 * the {@link isDriveFileId} guard, and the Drive models.
 */

export { DriveClient, isDriveFileId } from '@/domain/modules/drive/api/client';
export {
  DriveFileSchema,
  type DriveFile,
  DriveFileListResponseSchema,
  type DriveFileListResponse,
} from '@/domain/modules/drive/api/models';
