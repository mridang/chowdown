import { describe, expect, it } from '@jest/globals';

import { ForgetRecipe } from '@/domain/workflows/forget-recipe';
import { fakeDb } from '../../fixtures/db/fake-db';

describe('ForgetRecipe', () => {
  it('clears the recipe, its photo addresses, its embedding and its heart in one batch', async () => {
    const { db, batches } = fakeDb();
    await new ForgetRecipe(db).run(1, 'abc');
    expect(batches[0]).toHaveLength(4);
  });
});
