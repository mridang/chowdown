import { describe, expect, it } from '@jest/globals';

import { PageSkeleton } from '@/domain/views/site/page-skeleton';
import { html } from '../../../helpers/render';

describe('PageSkeleton', () => {
  it('tells assistive technology the page is loading', () => {
    const out = html(<PageSkeleton />);
    expect(out).toContain('<output');
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain('Loading');
  });

  it('stands in for four cards', () => {
    expect(html(<PageSkeleton />).match(/h-64/gu)).toHaveLength(4);
  });

  it('sits in the same page column as the page it stands in for', () => {
    expect(html(<PageSkeleton />)).toContain('max-w-360');
  });
});
