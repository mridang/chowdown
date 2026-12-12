import { describe, expect, it } from '@jest/globals';

import { isDriveFileId } from '@/domain/pure/drive/api';

describe('isDriveFileId', () => {
  it('accepts the characters Drive ids are made of', () => {
    expect(isDriveFileId('1AbC_-xyz9')).toBe(true);
  });

  it.each(['', 'a b', "a'b", 'a/b', 'a.cook', '../x'])(
    'refuses anything that could change a query (%j)',
    (id) => {
      expect(isDriveFileId(id)).toBe(false);
    },
  );
});
