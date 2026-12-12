import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';
import { z } from 'zod';

import { SITE_URL } from '@/domain/pure/site';
import {
  CAPABILITIES,
  INSTRUCTIONS,
  SERVER_INFO,
  SERVER_INFO_META_KEY,
  SERVER_VERSION,
  UI_EXTENSION_ID,
} from '@/domain/mcp/server-info';
import { TOOLS } from '@/domain/mcp/tool-definitions';

const FETCH_THAT_PAGE = /fetch that page once more/u;
const NEVER_FETCHES = /never fetches/iu;

const root = process.cwd();

/** The width and height written in a PNG file's header. */
async function pngSize(file: string): Promise<string> {
  const bytes = await readFile(path.join(root, 'public', file));
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe('SERVER_VERSION', () => {
  it('is the version in package.json', async () => {
    const manifest = z
      .object({ version: z.string() })
      .parse(
        JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')),
      );
    expect(SERVER_VERSION).toBe(manifest.version);
  });
});

const listing = z
  .object({
    version: z.string(),
    title: z.string(),
    description: z.string(),
    websiteUrl: z.string(),
    icons: z.array(
      z.looseObject({
        src: z.string(),
        mimeType: z.string(),
        sizes: z.array(z.string()),
      }),
    ),
    remotes: z.array(z.looseObject({ type: z.string(), url: z.string() })),
  })
  .parse(JSON.parse(await readFile(path.join(root, 'server.json'), 'utf8')));

describe('server.json', () => {
  it('has the version of the server', () => {
    expect(listing.version).toBe(SERVER_VERSION);
  });

  it('names the server and its website as the server reports them', () => {
    expect(listing.title).toBe(SERVER_INFO.title);
    expect(listing.websiteUrl).toBe(SERVER_INFO.websiteUrl);
  });

  it('fits the 100 characters the registry allows for a description', () => {
    expect(listing.description.length).toBeLessThanOrEqual(100);
  });

  it('lists the same icons as the server', () => {
    expect(listing.icons).toEqual(
      SERVER_INFO.icons.map((icon) => ({
        src: icon.src,
        mimeType: icon.mimeType,
        sizes: [...icon.sizes],
      })),
    );
  });

  it('points to the MCP endpoint', () => {
    expect(listing.remotes).toEqual([
      { type: 'streamable-http', url: `${SITE_URL}/mcp` },
    ]);
  });
});

describe('SERVER_INFO', () => {
  it('names the server, describes it and points to its website', () => {
    expect(SERVER_INFO).toMatchObject({
      name: 'chowdown',
      title: 'Chowdown',
      version: SERVER_VERSION,
      websiteUrl: 'https://chowdown.apps.mrida.ng',
    });
    expect(SERVER_INFO.description.length).toBeGreaterThan(20);
  });

  it('is keyed in results by the name the protocol reserves', () => {
    expect(SERVER_INFO_META_KEY).toBe('io.modelcontextprotocol/serverInfo');
  });

  it.each(SERVER_INFO.icons)(
    'lists icons that are absolute HTTPS addresses on this site, to real PNG files of the size they claim (%j)',
    async (icon) => {
      expect(SERVER_INFO.icons.length).toBeGreaterThan(0);
      expect(icon.src.startsWith(`${SITE_URL}/icons/`)).toBe(true);
      expect(new URL(icon.src).protocol).toBe('https:');
      expect(icon.mimeType).toBe('image/png');
      const file = new URL(icon.src).pathname.slice(1);
      expect(icon.sizes).toEqual([await pngSize(file)]);
    },
  );
});

describe('CAPABILITIES', () => {
  it('declare tools, resources, prompts and the MCP Apps extension, and nothing the server does not do', () => {
    expect(CAPABILITIES).toEqual({
      tools: {},
      resources: {},
      prompts: {},
      extensions: { 'io.modelcontextprotocol/ui': {} },
    });
    expect(UI_EXTENSION_ID).toBe('io.modelcontextprotocol/ui');
  });

  it.each(['logging', 'completions', 'tasks'])(
    'promise no change notifications and no subscriptions (%j)',
    (unsupported) => {
      expect(CAPABILITIES.tools).not.toHaveProperty('listChanged');
      expect(CAPABILITIES.resources).not.toHaveProperty('listChanged');
      expect(CAPABILITIES.resources).not.toHaveProperty('subscribe');
      expect(CAPABILITIES.prompts).not.toHaveProperty('listChanged');
      expect(CAPABILITIES).not.toHaveProperty(unsupported);
    },
  );
});

describe('INSTRUCTIONS', () => {
  it('do not claim the server never fetches pages, because import_recipe and tag_recipe do', () => {
    expect(INSTRUCTIONS).not.toMatch(NEVER_FETCHES);
    expect(INSTRUCTIONS).toMatch(FETCH_THAT_PAGE);
  });

  it('only name tools that exist', () => {
    const names = TOOLS.map((t) => t.name) as readonly string[];
    const mentioned = Array.from(
      INSTRUCTIONS.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/gu),
      (m) => m[0],
    );
    for (const name of mentioned) {
      expect(mentioned.length).toBeGreaterThan(5);
      expect(names).toContain(name);
    }
  });

  it('stay short enough to be worth reading on every conversation', () => {
    expect(INSTRUCTIONS.length).toBeLessThan(1800);
  });

  it('say how to choose between the four ways of finding recipes, and how to page', () => {
    for (const tool of [
      'browse_recipes',
      'recipes_from_ingredients',
      'search_recipes',
      'find_recipes',
    ]) {
      expect(INSTRUCTIONS).toContain(tool);
    }
    expect(INSTRUCTIONS).toContain('`offset`');
  });

  it('tell the assistant where to connect Drive', () => {
    expect(INSTRUCTIONS).toContain(`${SITE_URL}/app`);
  });
});
