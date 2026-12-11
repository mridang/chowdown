import { describe, expect, it } from '@jest/globals';

import { Facts } from '@/domain/site/views/landing/facts';
import { html } from '../../../../helpers/render';

describe('Facts', () => {
  it('is a description list of three figures', () => {
    const out = html(<Facts />);
    expect(out).toContain('<dl');
    expect(out.match(/<dt/gu)).toHaveLength(3);
    expect(out.match(/<dd/gu)).toHaveLength(3);
    expect(out).toContain('1 folder');
    expect(out).toContain('.cook');
    expect(out).toContain('0 ads');
  });
});
