import { describe, expect, it } from '@jest/globals';

import { bufferSource } from '@/domain/pure/util/buffer-source';

describe('bufferSource', () => {
  it('copies the bytes into a fresh array', () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    const copy = bufferSource(bytes);
    expect(copy).not.toBe(bytes);
    expect(copy).toEqual(bytes);
  });
});
