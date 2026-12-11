import { describe, expect, it } from '@jest/globals';

import { HeroVisual } from '@/domain/site/views/landing/hero-visual';
import { RECIPES } from '@/domain/site/views/landing/demo-recipes';
import { html } from '../../../../helpers/render';

describe('HeroVisual', () => {
  it('shows the text file and the rendered recipe side by side', () => {
    const out = html(<HeroVisual recipe={RECIPES[0]} />);
    expect(out).toContain('A recipe as a plain text file');
    expect(out).toContain(`${RECIPES[0].title} in Chowdown`);
  });
});
