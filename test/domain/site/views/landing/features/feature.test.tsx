import { describe, expect, it } from '@jest/globals';

import { Feature } from '@/domain/site/views/landing/features/feature';
import { html } from '../../../../../helpers/render';

const feature = (flip = false) =>
  html(
    <Feature eyebrow="Eyebrow" title="Title" body="Body text" flip={flip}>
      <span>picture</span>
    </Feature>,
  );

describe('Feature', () => {
  it('shows the eyebrow, heading, paragraph and picture', () => {
    const out = feature();
    expect(out).toContain('Eyebrow');
    expect(out).toContain('<h2');
    expect(out).toContain('Title');
    expect(out).toContain('Body text');
    expect(out).toContain('picture');
  });

  it('swaps the sides only when flipped', () => {
    expect(feature()).not.toContain('lg:order');
    const flipped = feature(true);
    expect(flipped).toContain('lg:order-2');
    expect(flipped).toContain('lg:order-1');
  });
});
