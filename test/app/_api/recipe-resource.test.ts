import { describe, expect, it } from '@jest/globals';

import { recipeSummary } from '@/app/_api/recipe-resource';
import { aRecipe } from '../../fixtures/recipe';
import type { Recipe } from '@/domain/modules/recipes';

const row = (tags: string | null): Recipe =>
  aRecipe({
    drive_file_id: 'abc',
    name: 'Curry.cook',
    title: 'Curry',
    source: '>> cuisine: Indian\n\nCook @chicken{500%g}.\n',
    tags,
  });

describe('recipeSummary', () => {
  it('gives a row indexed before eating styles existed its eating style', () => {
    const summary = recipeSummary(row('{"cuisine":["Indian"]}'), false);
    expect(summary.tags).toEqual({
      cuisine: ['Indian'],
      diet_type: ['Non-vegetarian'],
    });
  });

  it('survives a row with unreadable tags', () => {
    expect(recipeSummary(row('{nope'), false).tags['diet_type']).toEqual([
      'Non-vegetarian',
    ]);
  });
});
