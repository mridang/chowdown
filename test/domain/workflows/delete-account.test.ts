import { describe, expect, it } from '@jest/globals';

import { DeleteAccount } from '@/domain/workflows/delete-account';
import type { AccountEraser } from '@/domain/workflows/delete-account';

describe('DeleteAccount', () => {
  it('asks the eraser to remove the person', async () => {
    const erased: number[] = [];
    const eraser: AccountEraser = {
      erase: async (userId) => {
        erased.push(userId);
      },
    };
    await new DeleteAccount(eraser).run(7);
    expect(erased).toEqual([7]);
  });
});
