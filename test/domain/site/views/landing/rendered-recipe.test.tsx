import { describe, expect, it } from '@jest/globals';

import { RECIPES } from '@/domain/site/views/landing/demo-recipes';
import { RenderedRecipe } from '@/domain/site/views/landing/rendered-recipe';
import { html } from '../../../../helpers/render';

describe('RenderedRecipe', () => {
  const recipe = RECIPES[0];
  const out = html(<RenderedRecipe recipe={recipe} />);

  it('is labelled with the recipe it shows', () => {
    expect(out).toContain(`aria-label="${recipe.title} in Chowdown"`);
  });

  it('shows the title, the servings and a time', () => {
    expect(out).toContain(recipe.title);
    expect(out).toContain(`Serves ${recipe.servings}`);
    expect(out).toContain('min');
  });
});
