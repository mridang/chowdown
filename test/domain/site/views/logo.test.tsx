import { describe, expect, it } from '@jest/globals';

import { Logo } from '@/domain/site/views/logo';
import { cssClassesOf, html } from '../../../helpers/render';

describe('Logo', () => {
  it('is the wordmark and a descriptor, linking home', () => {
    const out = html(<Logo />);
    expect(out).toContain('href="/"');
    expect(out).toContain('Chowdown');
    expect(out).toContain('Recipe keeper');
  });

  it('accepts extra classes, such as the footer scaling it up', () => {
    expect(cssClassesOf(html(<Logo className="scale-125" />), 'a')).toContain(
      'scale-125',
    );
  });
});
