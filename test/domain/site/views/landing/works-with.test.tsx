import { describe, expect, it } from '@jest/globals';

import { WorksWith } from '@/domain/site/views/landing/works-with';
import { html } from '../../../../helpers/render';

describe('WorksWith', () => {
  it('names what chowdown works with', () => {
    const out = html(<WorksWith />);
    expect(out).toContain('Google Drive');
    expect(out).toContain('ChatGPT');
    expect(out).toContain('Claude');
  });
});
