import { describe, expect, it } from '@jest/globals';

import { OTHER_FLOWS } from '@/domain/auth/hooks';
import { completeDriveConnect } from '@/domain/auth/drive-callback';

describe('the other asks of a Google round trip', () => {
  it('has connecting Drive, and finishes it with the Drive completion', () => {
    expect(OTHER_FLOWS.drive.complete).toBe(completeDriveConnect);
  });

  it('sends a failed Drive connect back to the Drive result on the app page', () => {
    expect(OTHER_FLOWS.drive.failurePath('error')).toBe('/app?drive=error');
    expect(OTHER_FLOWS.drive.failurePath('denied')).toBe('/app?drive=denied');
  });
});
