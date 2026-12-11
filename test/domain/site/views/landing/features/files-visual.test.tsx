import { describe, expect, it } from '@jest/globals';

import { RECIPES } from '@/domain/site/views/landing/demo-recipes';
import { FilesVisual } from '@/domain/site/views/landing/features/files-visual';
import { html } from '../../../../../helpers/render';

describe('FilesVisual', () => {
  const out = html(<FilesVisual recipes={RECIPES} />);

  it('shows a Drive folder and a file open beside it', () => {
    expect(out).toContain('A Google Drive folder of recipe files');
    expect(out).toContain('A recipe as a plain text file');
  });

  it('lists up to six files, the first one highlighted', () => {
    expect(out.match(/<li/gu)).toHaveLength(6);
    expect(out.match(/bg-marigold\/25/gu)).toHaveLength(1);
  });
});
