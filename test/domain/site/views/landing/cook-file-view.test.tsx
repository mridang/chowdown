import { describe, expect, it } from '@jest/globals';

import { CookFile } from '@/domain/site/views/landing/cook-file-view';
import { RECIPES } from '@/domain/site/views/landing/demo-recipes';
import { html } from '../../../../helpers/render';

const Z0_COOK = /[a-z0-9-]\.cook/u;

const recipe = RECIPES.find((r) => r.cooklang)!;

describe('CookFile', () => {
  it('is a window titled with the recipe file name', () => {
    const out = html(<CookFile recipe={recipe} />);
    expect(out).toContain('aria-label="A recipe as a plain text file"');
    expect(out).toMatch(Z0_COOK);
  });

  it('highlights ingredients in the file', () => {
    expect(html(<CookFile recipe={recipe} />)).toContain('bg-marigold/40');
  });

  it('shows no more lines than asked for', () => {
    const lines = (n: number) =>
      html(<CookFile recipe={recipe} lines={n} />).match(
        /<span class="block">/gu,
      )?.length;
    expect(lines(3)).toBe(3);
    expect(lines(5)).toBeGreaterThan(3);
  });
});
