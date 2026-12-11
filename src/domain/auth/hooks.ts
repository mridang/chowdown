/**
 * @packageDocumentation
 *
 * What this app does at the edge of a Google round trip that is not signing in:
 * connecting Google Drive, the one other ask a round trip can be for (see
 * `drive-return.ts` and `drive-callback.ts`). Signing in itself is Better Auth's,
 * with the new user recorded by `claimUser` through its sign-up hook.
 */

import { driveResultPath } from '@/domain/modules/drive/access';
import { completeDriveConnect } from '@/domain/auth/drive-callback';

/** The asks besides signing in, by the purpose label in their `state` (see `EXTRA_PURPOSES` in `app.ts`). */
export const OTHER_FLOWS = {
  drive: { failurePath: driveResultPath, complete: completeDriveConnect },
};
