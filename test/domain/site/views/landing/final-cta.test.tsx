import { describe, expect, it } from '@jest/globals';

import { FinalCta } from '@/domain/site/views/landing/final-cta';
import { html } from '../../../../helpers/render';

describe('FinalCta', () => {
  const out = html(<FinalCta />);

  it('invites people to start and offers the sign-in link', () => {
    expect(out).toContain('Start your collection today');
    expect(out).toContain('href="/auth/login"');
  });
});
