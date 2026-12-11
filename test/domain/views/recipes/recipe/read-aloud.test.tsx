import { describe, expect, it } from '@jest/globals';

import { ReadAloudButton } from '@/domain/views/recipes/recipe/read-aloud';
import { RecipeStateProvider } from '@/domain/views/recipes/recipe/recipe-state';
import { html } from '../../../../helpers/render';

describe('ReadAloudButton', () => {
  it('is not rendered where the browser cannot speak (and on the server)', () => {
    const out = html(
      <RecipeStateProvider servings={4} initialUnits="original">
        <ReadAloudButton
          tokens={[{ kind: 'text', text: 'Chop.' }]}
          number={1}
        />
      </RecipeStateProvider>,
    );
    expect(out).toBe('');
  });
});
