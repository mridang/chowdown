import { describe, expect, it } from '@jest/globals';

import { RECIPES } from '@/domain/site/views/landing/demo-recipes';
import { FiltersVisual } from '@/domain/site/views/landing/features/filters-visual';
import { html } from '../../../../../helpers/render';

describe('FiltersVisual', () => {
  const out = html(<FiltersVisual recipes={RECIPES} />);

  it.each([
    'Difficulty',
    'Time',
    'Easy',
    'Medium',
    'Hard',
    'Up to 15 min',
    '16–30 min',
  ])('shows the difficulty and time groups with their options (%j)', (text) => {
    expect(out).toContain(text);
  });

  it('ticks exactly two options', () => {
    expect(out.match(/bg-ink text-white/gu)).toHaveLength(2);
  });

  it('counts the easy recipes next to Easy', () => {
    const easy = RECIPES.filter((r) => r.difficulty === 'Easy').length;
    expect(out).toContain(`>${easy}</span>`);
  });
});
