import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from '@jest/globals';

import {
  BRAND_NAME,
  BRAND_URL,
  CRAWLABLE_PATHS,
  MANIFEST_EXTRAS,
  PRIVATE_PATHS,
  SITEMAP_PAGES,
} from '@/app/_brand';
import { PRIVACY_LAST_UPDATED, TERMS_LAST_UPDATED } from '@/domain/pure/site';
import { pngSize } from '../png';

const ESC_A_HYPHEN_Z_PLUS = /\b[a-z]+(_[a-z]+)+\b/u;

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

describe('the brand', () => {
  it('is named and placed as the site says', () => {
    expect(BRAND_NAME).toBe('Chowdown');
    expect(BRAND_URL).toBe('https://chowdown.apps.mrida.ng');
  });
});

describe('what crawlers may read', () => {
  it('is the landing page and the legal pages only', () => {
    expect(CRAWLABLE_PATHS).toEqual(['/$', '/privacy', '/terms']);
    expect(SITEMAP_PAGES.map((page) => page.path)).toEqual([
      '/',
      '/privacy',
      '/terms',
    ]);
  });

  it('dates the legal pages by the day their text last changed', () => {
    expect(SITEMAP_PAGES[1]?.lastModified).toBe(PRIVACY_LAST_UPDATED);
    expect(SITEMAP_PAGES[2]?.lastModified).toBe(TERMS_LAST_UPDATED);
    expect(SITEMAP_PAGES[0]?.lastModified).toBeUndefined();
  });

  it('keeps crawlers out of somebody’s own recipes and the account endpoints', () => {
    expect(PRIVATE_PATHS).toEqual(
      expect.arrayContaining([
        '/app/',
        '/app$',
        '/app?',
        '/recipe/',
        '/recipes/',
        '/connect',
        '/api/',
        '/auth/',
        '/oauth/',
      ]),
    );
  });

  // `Disallow: /app` is a prefix rule and used to hide /apple-icon.png too.
  it('does not let the app’s own paths hide its icon, whose name starts the same way', () => {
    expect(PRIVATE_PATHS).not.toContain('/app');
  });
});

describe('what the installed app offers', () => {
  const root = process.cwd();

  it('shows Chrome its richer install dialog: screenshots for both form factors, each a real PNG', async () => {
    const shots = MANIFEST_EXTRAS.screenshots ?? [];
    for (const shot of shots) {
      expect(shots.filter((s) => s.form_factor === 'wide')).toHaveLength(2);
      expect(shots.filter((s) => s.form_factor === 'narrow')).toHaveLength(3);
      expect(shots.length).toBeLessThanOrEqual(8);
      expect(shot.type).toBe('image/png');
      expect(shot.label).toBeTruthy();
      expect(shot.src.startsWith('/screenshots/')).toBe(true);
      expect(await exists(path.join(root, 'public', shot.src))).toBe(true);
      const { width, height } = await pngSize(
        path.join(root, 'public', shot.src),
      );
      expect(shot.sizes).toBe(`${width}x${height}`);
    }
  });

  it('can be shared to: a GET to the add-recipes page carrying title, text and url', () => {
    expect(MANIFEST_EXTRAS.share_target).toEqual({
      action: '/recipes/add',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: { title: 'title', text: 'text', url: 'url' },
    });
  });

  it('shares to a page that exists', async () => {
    expect(
      await exists(
        path.join(root, 'src/app/(site)/(pages)/recipes/add/page.tsx'),
      ),
    ).toBe(true);
  });

  it('has a shortcut each for the library, the favourites and adding a recipe', () => {
    expect(MANIFEST_EXTRAS.shortcuts?.map((s) => s.url)).toEqual([
      '/app',
      '/app?fav=1',
      '/recipes/add',
    ]);
  });
});

describe('what assistants are told', () => {
  const readLlms = async () =>
    readFile(path.join(process.cwd(), 'public/llms.txt'), 'utf8');

  it('names the MCP address and does not hand-list tools that may change', async () => {
    const llms = await readLlms();
    expect(llms).toContain(`${BRAND_URL}/mcp`);
    expect(llms).not.toMatch(ESC_A_HYPHEN_Z_PLUS);
  });

  it('puts the Cooklang spec under Optional, where outside links belong', async () => {
    const llms = await readLlms();
    expect(llms.split('\n## Optional', 2)[1]).toContain(
      'https://cooklang.org/',
    );
  });
});
