import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { planImport } from '@/domain/pure/recipe-import/import-blob';
import { PrepareImport } from '@/domain/workflows/prepare-import';
import { fakeEnv } from '../../fixtures/env';

const AI_ERROR = /AiError|1234/u;

/** A page carrying a schema.org Recipe, so no model call is needed. */
const PAGE = `<html><script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe',
  name: 'Pasta',
  recipeIngredient: ['200 g pasta'],
  recipeInstructions: ['Boil the pasta.', 'Drain it.'],
})}</script></html>`;

/** An env whose model answers every request with `response`. */
function envAnswering(response: string) {
  const run = jest.fn(async () => ({ response }));
  return { env: fakeEnv({ AI: { run } }), run };
}

const MODEL_COOKLANG = '>> title: Soup\n\nSimmer @leek{2} for ~{20%minutes}.\n';

/** Prepare what `text` plans to. */
const prepare = async (text: string, env: CloudflareEnv) =>
  new PrepareImport(() => env).run(planImport(text));

afterEach(() => {
  jest.restoreAllMocks();
});

describe('PrepareImport', () => {
  it('returns nothing for no units, without calling the model', async () => {
    const { env, run } = envAnswering('');
    expect(await new PrepareImport(() => env).run([])).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });

  it('drafts a linked page from its structured data and remembers the link', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(PAGE, { status: 200 }));
    // The tagging pass calls the model; answer it with nothing usable.
    const { env } = envAnswering('{}');
    const items = await prepare('see https://a.com/pasta', env);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      status: 'DRAFT',
      title: 'Pasta',
      source_url: 'https://a.com/pasta',
    });
    expect(items[0]?.cooklang).toContain('@pasta{200%g}');
  });

  it('drafts pasted prose through the model, with no source link', async () => {
    const { env } = envAnswering(MODEL_COOKLANG);
    const items = await prepare(
      'Simmer two leeks for twenty minutes until soft and sweet.',
      env,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ status: 'DRAFT', title: 'Soup' });
    expect(items[0]).not.toHaveProperty('source_url');
  });

  it('turns a link that cannot be fetched into a failed item, not an error', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('no', { status: 403 }));
    const { env } = envAnswering(MODEL_COOKLANG);
    const items = await prepare('https://blocked.example.com/r', env);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      status: 'FAILED',
      title: 'https://blocked.example.com/r',
      source_url: 'https://blocked.example.com/r',
    });
    expect(items[0]?.problem).toBe(
      "Couldn't import https://blocked.example.com/r: fetch failed (403). Paste the recipe text directly instead.",
    );
  });

  it('lets one bad unit fail without stopping the others, in order', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('no', { status: 500 }))
      .mockResolvedValueOnce(new Response(PAGE, { status: 200 }));
    const { env } = envAnswering('{}');
    const items = await prepare(
      'https://bad.example.com/a https://good.example.com/b',
      env,
    );
    expect(items.map((index) => index.status)).toEqual(['FAILED', 'DRAFT']);
  });

  it('prepares no more than ten units, whatever it is given', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(PAGE));
    const { env } = envAnswering('{}');
    const text = Array.from(
      { length: 25 },
      (_, index) => `https://a.example.com/${index}`,
    ).join(' ');
    const items = await prepare(text, env);
    expect(items).toHaveLength(10);
    expect(fetch).toHaveBeenCalledTimes(10);
  });

  it('adds the author the fetched page names to a recipe the model converted', async () => {
    const html =
      '<html><head><meta name="author" content="Liz Marino"></head><body>A recipe for soup with no structured data at all.</body></html>';
    globalThis.fetch = async () =>
      new Response(html, {
        headers: { 'content-type': 'text/html' },
      });
    const { env } = envAnswering(MODEL_COOKLANG);
    const [item] = await prepare('https://soup.example.com/leek', env);
    expect(item?.status).toBe('DRAFT');
    expect(item?.cooklang).toContain('>> author: Liz Marino');
  });

  describe('why an item failed, in a fixed vocabulary', () => {
    /** The problem sentence of the only item an import of `text` made. */
    async function problemOf(text: string, env: CloudflareEnv) {
      const [item] = await prepare(text, env);
      expect(item?.status).toBe('FAILED');
      return item?.problem;
    }

    it('says not a recipe when the model gives nothing back', async () => {
      const { env } = envAnswering('');
      expect(
        await problemOf(
          'A long paragraph of cooking prose that the model cannot make sense of.',
          env,
        ),
      ).toBe(
        "Couldn't import pasted text: not a recipe. Paste the recipe text directly instead.",
      );
    });

    it('says not a recipe, instead of drafting an empty one, when the model answers with a placeholder sentence', async () => {
      const { env } = envAnswering(
        '>> title: Chocolate Cake\n\nRecipe content is unavailable.\n',
      );
      expect(
        await problemOf(
          'A long paragraph about chocolate cake that never lists a single ingredient or step.',
          env,
        ),
      ).toBe(
        "Couldn't import pasted text: not a recipe. Paste the recipe text directly instead.",
      );
    });

    it('still drafts a recipe that has ingredients, however short its method', async () => {
      const { env } = envAnswering(
        '>> title: Toast\n\nToast @bread{2%slices}.\n',
      );
      const [item] = await prepare(
        'A paragraph telling you to toast two slices of bread until golden.',
        env,
      );
      expect(item?.status).toBe('DRAFT');
    });

    it('names a failed pasted recipe plainly', async () => {
      const { env } = envAnswering('');
      const items = await prepare(
        'A long paragraph of cooking prose that the model cannot make sense of.',
        env,
      );
      expect(items[0]).toMatchObject({
        status: 'FAILED',
        title: 'Pasted recipe',
      });
    });

    it('says converter unavailable, never what the model service said', async () => {
      const env = fakeEnv({
        AI: {
          run: jest.fn(async () => {
            throw new Error(
              'AiError: 3040: Capacity temporarily exceeded for acct 1234',
            );
          }),
        },
      });
      const problem = await problemOf(
        'Simmer two leeks for twenty minutes until soft and sweet.',
        env,
      );
      expect(problem).toContain('converter unavailable');
      expect(problem).not.toMatch(AI_ERROR);
    });

    it('says unreachable when the request itself fails', async () => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockRejectedValue(new TypeError('fetch failed'));
      const { env } = envAnswering(MODEL_COOKLANG);
      expect(await problemOf('https://down.example.com/r', env)).toContain(
        ': unreachable.',
      );
    });

    it('says blocked for an address it will not fetch, with no request', async () => {
      const fetch = jest.spyOn(globalThis, 'fetch');
      const { env } = envAnswering(MODEL_COOKLANG);
      expect(await problemOf('http://127.0.0.1:8080/admin', env)).toContain(
        ': blocked.',
      );
      expect(fetch).not.toHaveBeenCalled();
    });

    it('says not a web page for a download', async () => {
      jest.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('%PDF', {
          headers: { 'content-type': 'application/pdf' },
        }),
      );
      const { env } = envAnswering(MODEL_COOKLANG);
      expect(await problemOf('https://a.example.com/r.pdf', env)).toContain(
        ': not a web page.',
      );
    });

    it('says unexpected error for anything else, without its words', async () => {
      const env = fakeEnv({
        AI: {
          run: async () => ({
            get response(): string {
              throw new Error('secret internals');
            },
          }),
        },
      });
      const problem = await problemOf(
        'Simmer two leeks for twenty minutes until soft and sweet.',
        env,
      );
      expect(problem).toContain(': unexpected error.');
      expect(problem).not.toContain('secret');
    });
  });
});
