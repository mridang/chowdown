import {
  CallToolResultSchema,
  GetPromptResultSchema,
  ListPromptsResultSchema,
  ListResourceTemplatesResultSchema,
  ListResourcesResultSchema,
  ListToolsResultSchema,
  ReadResourceResultSchema,
} from '@modelcontextprotocol/core';
import { describe, expect, it, jest } from '@jest/globals';

import { isObject } from '@/domain/pure/http/api/json';
import { SCENARIO_TOOLS } from '@/domain/mcp/scenarios';
import {
  CACHE_HINTS,
  RESOURCE_PAGE_SIZE,
  handleMcpMessage,
  readCache,
  isAdvertisedTool,
} from '@/domain/mcp/server';
import { callTool } from '@/domain/mcp/tool-calls';
import {
  InvalidToolArgumentsError,
  UnknownToolError,
  textResult,
} from '@/domain/mcp/kit';
import {
  CAPABILITIES,
  INSTRUCTIONS,
  SERVER_INFO,
} from '@/domain/mcp/server-info';
import { APP_RESOURCES } from '@/domain/mcp/ui-resources';
import { TOOL_SCOPE_LOOKUP, TOOLS } from '@/domain/mcp/tool-definitions';
import { SCOPE_READ, SCOPE_WRITE, ScopePolicy } from '@/domain/modules/oauth';

const scopes = new ScopePolicy();
import {
  PANCAKES,
  call,
  fakeServices,
  folder,
} from '../../fixtures/mcp/tool-fakes';
import { aUser } from '../../fixtures/user';
import type { ToolRunner } from '@/domain/mcp/server';
import type { JsonRpcResponse } from '@/domain/mcp/kit';
import type { RecipeLister } from '@/domain/mcp/recipe-resources';

const collator = new Intl.Collator();

const INVALID_ARGUMENTS_FOR =
  /Invalid arguments for get_recipe: .*`recipe` is required.*`limit` is not an argument/u;

/** The address of a view the server serves. */
const FIRST_VIEW = APP_RESOURCES.at(0)?.uri ?? '';

/** The `result` of a reply that must carry one; an error or no reply fails the test. */
function resultFrom(
  reply: JsonRpcResponse | null | undefined,
): Readonly<Record<string, unknown>> {
  if (!reply || !('result' in reply) || !isObject(reply.result)) {
    throw new Error(`expected an object result, got ${JSON.stringify(reply)}`);
  }
  return reply.result;
}

/** The message of a reply that must be an error; a result or no reply fails the test. */
function errorMessageFrom(reply: JsonRpcResponse | null | undefined): string {
  if (!reply || !('error' in reply)) {
    throw new Error(`expected an error, got ${JSON.stringify(reply)}`);
  }
  return reply.error.message;
}

/** A recipe lister for a user with nothing cached, so no test reaches for a database. */
const noRecipes: RecipeLister = async () => [];

/** A lister over `count` recipes named `Recipe 000`, `Recipe 001` … in name order. */
function recipesNumbered(count: number): RecipeLister {
  return async (_user, offset, limit) =>
    Array.from(
      { length: Math.max(0, Math.min(limit, count - offset)) },
      (_, index) => ({
        id: `id${offset + index}`,
        name: `Recipe ${String(offset + index).padStart(3, '0')}.cook`,
      }),
    );
}

describe('MCP tool scopes', () => {
  it('only lets read-only tools through with the read scope', () => {
    const readTools = TOOLS.filter(
      (t) => scopes.forTool(t.name, TOOL_SCOPE_LOOKUP) === SCOPE_READ,
    ).map((t) => t.name);
    expect(readTools.toSorted((a, b) => collator.compare(a, b))).toEqual([
      'browse_recipes',
      'find_recipes',
      'find_similar',
      'get_recipe',
      'list_filters',
      'list_recipes',
      'recipes_from_ingredients',
      'search_recipes',
    ]);
  });

  it('treats every other tool as a write, so new tools are protected by default', () => {
    const writeTools = TOOLS.filter(
      (t) => scopes.forTool(t.name, TOOL_SCOPE_LOOKUP) === SCOPE_WRITE,
    ).map((t) => t.name);
    expect(writeTools).toEqual(
      expect.arrayContaining([
        'import_recipe',
        'add_recipe',
        'tag_recipe',
        'set_recipe_images',
        'favourite_recipe',
      ]),
    );
    expect(scopes.forTool('a_tool_added_next_year', TOOL_SCOPE_LOOKUP)).toBe(
      SCOPE_WRITE,
    );
  });
});

describe('handleMcpMessage without Google Drive', () => {
  const noDrive = aUser({ id: 1, refresh_token_enc: null });

  it('tells the assistant how to fix it, as a tool error, when Drive is not connected', async () => {
    const reply = await handleMcpMessage(noDrive, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'get_recipe', arguments: { name: 'pancakes' } },
    });
    const result = CallToolResultSchema.parse(resultFrom(reply));
    const text = result.content
      .flatMap((item) => (item.type === 'text' ? [item.text] : []))
      .join('\n');
    expect(result.isError).toBe(true);
    expect(text).toContain('Connect Google Drive');
    expect(text).toContain('https://chowdown.apps.mrida.ng');
  });

  it.each(['notifications/initialized', 'notifications/cancelled'])(
    'gives no reply to any notification (%j)',
    async (method) => {
      expect(
        await handleMcpMessage(noDrive, { jsonrpc: '2.0', method }),
      ).toBeNull();
    },
  );
});

describe('handleMcpMessage routing', () => {
  const someone = aUser({ id: 1, refresh_token_enc: null });
  const MODERN_META = {
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
  };
  const send = async (message: Record<string, unknown>) =>
    handleMcpMessage(
      someone,
      { jsonrpc: '2.0', id: 1, ...message },
      undefined,
      noRecipes,
    );

  it('answers the handshake with a version both sides speak', async () => {
    const reply = await send({
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect(reply).toMatchObject({
      id: 1,
      result: {
        protocolVersion: '2025-03-26',
        serverInfo: { name: 'chowdown' },
      },
    });
  });

  it('describes itself to a client that does not handshake', async () => {
    const reply = await send({ method: 'server/discover' });
    expect(reply).toMatchObject({
      result: { resultType: 'complete', cacheScope: 'public' },
    });
  });

  it('answers ping with an empty result', async () => {
    expect(await send({ method: 'ping' })).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: {},
    });
  });

  it('marks results complete only for the newest revision', async () => {
    expect(
      await send({ method: 'tools/list', params: MODERN_META }),
    ).toMatchObject({
      result: { resultType: 'complete' },
    });
    expect(await send({ method: 'ping' })).not.toHaveProperty(
      'result.resultType',
    );
  });

  it.each(['initialize', 'ping'])(
    'answers %s for the older revisions, and says it was removed to the newest',
    async (method) => {
      expect(await send({ method })).toMatchObject({ result: {} });
      expect(await send({ method, params: MODERN_META })).toMatchObject({
        error: { code: -32_601 },
      });
    },
  );

  it('lists the tools', async () => {
    const reply = await send({ method: 'tools/list' });
    expect(reply).toMatchObject({ result: { tools: TOOLS } });
  });

  it('lists the views and serves their HTML', async () => {
    const listed = ListResourcesResultSchema.parse(
      resultFrom(await send({ method: 'resources/list' })),
    );
    expect(listed.resources.map((r) => r.uri)).toEqual(
      APP_RESOURCES.filter((r) => !r.legacy).map((r) => r.uri),
    );
    // (The real recipe lister finds no database in a test and lists nothing.)
    const [first] = APP_RESOURCES;
    const read = await send({
      method: 'resources/read',
      params: { uri: first?.uri },
    });
    expect(read).toMatchObject({
      result: {
        contents: [
          {
            uri: first?.uri,
            mimeType: 'text/html;profile=mcp-app',
          },
        ],
      },
    });
  });

  it('serves the older view addresses without listing them', async () => {
    const legacy = APP_RESOURCES.filter((r) => r.legacy);
    for (const view of legacy) {
      expect(legacy.length).toBeGreaterThan(0);
      expect(
        await send({ method: 'resources/read', params: { uri: view.uri } }),
      ).toMatchObject({ result: { contents: [{ uri: view.uri }] } });
    }
  });

  it('lists the template a single recipe is read at', async () => {
    expect(await send({ method: 'resources/templates/list' })).toMatchObject({
      result: {
        resourceTemplates: [{ uriTemplate: 'recipe:///{id}' }],
      },
    });
  });

  it('lists the prompts and returns one with its arguments filled in', async () => {
    const listed = ListPromptsResultSchema.parse(
      resultFrom(await send({ method: 'prompts/list' })),
    );
    expect(listed.prompts.map((p) => p.name)).toEqual([
      'what-should-i-cook',
      'use-up-ingredients',
      'plan-the-week',
    ]);
    expect(
      await send({
        method: 'prompts/get',
        params: {
          name: 'use-up-ingredients',
          arguments: { ingredients: 'eggs' },
        },
      }),
    ).toMatchObject({
      result: { messages: [{ role: 'user', content: { type: 'text' } }] },
    });
  });

  it('refuses an unknown prompt and a missing required argument as bad parameters', async () => {
    expect(
      await send({ method: 'prompts/get', params: { name: 'nope' } }),
    ).toMatchObject({ error: { code: -32_602 } });
    expect(
      await send({
        method: 'prompts/get',
        params: { name: 'use-up-ingredients' },
      }),
    ).toMatchObject({ error: { code: -32_602 } });
  });

  it('refuses an unknown view', async () => {
    expect(
      await send({ method: 'resources/read', params: { uri: 'ui://nope' } }),
    ).toMatchObject({ error: { code: -32_602 } });
  });

  it('refuses an unknown method', async () => {
    expect(await send({ method: 'wibble' })).toMatchObject({
      error: { code: -32_601, message: 'Method not found' },
    });
  });

  it('keeps the reason for a server fault to itself', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const reply = await handleMcpMessage(
      someone,
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_recipes', arguments: {} },
      },
      async () => {
        throw new Error('the database said something private');
      },
    );
    // The client learns nothing of why.
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32_603, message: 'Something went wrong on the server.' },
    });
    spy.mockRestore();
  });
});

describe('the tool catalogue', () => {
  it('has a unique name for every tool', () => {
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('is fully served: no advertised tool is unknown to the dispatcher', async () => {
    const empty = {
      user: aUser({ id: 1 }),
      token: 'tok',
      // eslint-disable-next-line sonarjs/no-undefined-assignment -- the key must be present with the value undefined, because the test is about an absent value and null means something else
      system: undefined,
      files: {
        list: async () => [],
        read: async () => '',
        create: async (name: string) => ({ id: name, name }),
        update: async () => undefined,
        index: async () => undefined,
      },
    };
    const needsDatabase = SCENARIO_TOOLS as readonly string[];
    // Empty arguments may well be refused as invalid; what must never happen is
    // that the dispatcher does not know the tool.
    const isUnknown = async (name: string): Promise<boolean> => {
      try {
        const result = await callTool(
          empty.user,
          { name, arguments: {} },
          {
            ...fakeServices(),
            openDrive: async () => empty,
          },
        );
        return result.content[0]?.text.startsWith('Unknown tool') ?? false;
      } catch (error) {
        return error instanceof UnknownToolError;
      }
    };
    const candidates = TOOLS.filter((t) => !needsDatabase.includes(t.name));
    const results = await Promise.all(
      candidates.map(async (t) => ((await isUnknown(t.name)) ? t.name : '')),
    );
    const unknown = results.filter(Boolean);
    expect(unknown).toEqual([]);
  });

  it.each(SCENARIO_TOOLS)('describes every scenario tool (%j)', (scenario) => {
    const names = TOOLS.map((t) => t.name) as readonly string[];
    expect(names).toContain(scenario);
  });
});

describe('handleMcpMessage — the newest revision', () => {
  const someone = aUser({ id: 1, refresh_token_enc: null });
  const MODERN = {
    _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    },
  };
  const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';
  const send = async (
    message: Record<string, unknown>,
    runTool?: ToolRunner,
  ): Promise<JsonRpcResponse | null> =>
    handleMcpMessage(
      someone,
      { jsonrpc: '2.0', id: 1, ...message },
      runTool,
      noRecipes,
    );
  const resultOf = async (
    message: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => resultFrom(await send(message));

  it.each([
    ['tools/list', undefined, CACHE_HINTS.list],
    ['resources/list', undefined, CACHE_HINTS.recipe],
    ['resources/read', { uri: FIRST_VIEW }, CACHE_HINTS.immutable],
    ['server/discover', undefined, CACHE_HINTS.discover],
  ])(
    'tells the client how long it may keep %s',
    async (method, params, hint) => {
      const result = await resultOf({
        method,
        params: { ...params, ...MODERN },
      });
      expect(result['ttlMs']).toBe(hint.ttlMs);
      expect(result['cacheScope']).toBe(hint.cacheScope);
      expect(result['resultType']).toBe('complete');
    },
  );

  it.each(Object.values(CACHE_HINTS))(
    'gives every cache hint a non-negative lifetime and a scope the spec knows (%j)',
    (hint) => {
      expect(Number.isInteger(hint.ttlMs)).toBe(true);
      expect(hint.ttlMs).toBeGreaterThanOrEqual(0);
      expect(['public', 'private']).toContain(hint.cacheScope);
    },
  );

  it('keeps the large view cached longer than the lists, and shares them all except what is per person', () => {
    expect(CACHE_HINTS.read.ttlMs).toBeGreaterThan(CACHE_HINTS.list.ttlMs);
    expect(CACHE_HINTS.immutable.ttlMs).toBeGreaterThan(CACHE_HINTS.read.ttlMs);
    const { recipe, ...everyoneHints } = CACHE_HINTS;
    for (const hint of Object.values(everyoneHints)) {
      expect(hint.cacheScope).toBe('public');
    }
    expect(recipe.cacheScope).toBe('private');
  });

  it('caches a view for everyone, and puts the cache hints on the lists the newest revision adds', async () => {
    for (const method of ['prompts/list', 'resources/templates/list']) {
      expect(await resultOf({ method, params: MODERN })).toMatchObject(
        CACHE_HINTS.list,
      );
    }
    expect(
      await resultOf({
        method: 'resources/read',
        params: { uri: FIRST_VIEW, ...MODERN },
      }),
    ).toMatchObject(CACHE_HINTS.immutable);
  });

  it('keeps a view for a day at its hashed address, and for less at an address whose content moves', () => {
    const current = APP_RESOURCES.filter((r) => !r.legacy);
    expect(current.length).toBeGreaterThan(0);
    for (const view of current) {
      expect(readCache({ contents: [{ uri: view.uri, text: 'x' }] })).toBe(
        CACHE_HINTS.immutable,
      );
    }
    for (const view of APP_RESOURCES.filter((r) => r.legacy)) {
      expect(readCache({ contents: [{ uri: view.uri, text: 'x' }] })).toBe(
        CACHE_HINTS.read,
      );
    }
    expect(
      readCache({
        contents: [{ uri: 'ui://chowdown/recipe-card-000000000000.html' }],
      }),
    ).toBe(CACHE_HINTS.read);
  });

  it('lets only the person who read a recipe reuse it, and a view be shared', () => {
    for (const uri of ['recipe:///abc', 'recipe://abc']) {
      expect(readCache({ contents: [{ uri, text: 'x' }] })).toBe(
        CACHE_HINTS.recipe,
      );
    }
    expect(readCache({ contents: [{ uri: FIRST_VIEW, text: 'x' }] })).toBe(
      CACHE_HINTS.immutable,
    );
    expect(readCache({})).toBe(CACHE_HINTS.read);
  });

  it('puts no cache hints on a prompt', async () => {
    const result = await resultOf({
      method: 'prompts/get',
      params: { name: 'what-should-i-cook', ...MODERN },
    });
    expect(result).not.toHaveProperty('ttlMs');
  });

  it.each([
    { method: 'ping' },
    {
      method: 'tools/call',
      params: { name: 'list_recipes', arguments: {}, ...MODERN },
    },
  ])(
    'puts no cache hints on results that are not cacheable (%j)',
    async (message) => {
      const reply = await send(message, async () => textResult('ok'));
      const result = resultFrom(reply);
      expect(result).not.toHaveProperty('ttlMs');
      expect(result).not.toHaveProperty('cacheScope');
    },
  );

  it('puts no cache hints on an error', async () => {
    const reply = await send({
      method: 'resources/read',
      params: { uri: 'ui://nope', ...MODERN },
    });
    expect(reply).not.toHaveProperty('result');
    expect(JSON.stringify(reply)).not.toContain('ttlMs');
  });

  it.each([
    { method: 'prompts/list', params: MODERN },
    { method: 'tools/list', params: MODERN },
    { method: 'resources/list', params: MODERN },
    { method: 'server/discover', params: MODERN },
  ])('names the server in the _meta of every result (%j)', async (message) => {
    const result = await resultOf(message);
    expect(result['_meta']).toMatchObject({ [SERVER_INFO_KEY]: SERVER_INFO });
  });

  it('adds the server to a result’s own _meta instead of replacing it', async () => {
    const withMeta: ToolRunner = async () => ({
      ...textResult('ok'),
      _meta: { 'openai/outputTemplate': 'ui://x' },
    });
    const reply = await send(
      {
        method: 'tools/call',
        params: { name: 'list_recipes', ...MODERN },
      },
      withMeta,
    );
    expect(resultFrom(reply)).toHaveProperty('_meta', {
      'openai/outputTemplate': 'ui://x',
      [SERVER_INFO_KEY]: SERVER_INFO,
    });
  });

  it('answers discovery the same with or without per-request metadata', async () => {
    const bare = await resultOf({ method: 'server/discover' });
    const full = await resultOf({ method: 'server/discover', params: MODERN });
    expect(bare).toEqual(full);
    expect(full).toMatchObject({
      supportedVersions: expect.arrayContaining(['2026-07-28', '2025-11-25']),
      capabilities: CAPABILITIES,
      instructions: INSTRUCTIONS,
    });
  });

  it('leaves a result for an older client exactly as the method made it', async () => {
    for (const method of ['tools/list', 'resources/list']) {
      const result = await resultOf({ method });
      expect(Object.keys(result)).toHaveLength(1);
    }
    const read = await resultOf({
      method: 'resources/read',
      params: { uri: FIRST_VIEW },
    });
    expect(Object.keys(read)).toEqual(['contents']);
  });

  it('does not treat an older version named in _meta as the newest era', async () => {
    const result = await resultOf({
      method: 'tools/list',
      params: {
        _meta: { 'io.modelcontextprotocol/protocolVersion': '2025-11-25' },
      },
    });
    expect(result).not.toHaveProperty('ttlMs');
    expect(result).not.toHaveProperty('resultType');
  });
});

describe('handleMcpMessage — what the server says about itself', () => {
  const someone = aUser({ id: 1, refresh_token_enc: null });
  const result = async (message: Record<string, unknown>) =>
    resultFrom(
      await handleMcpMessage(
        someone,
        {
          jsonrpc: '2.0',
          id: 1,
          ...message,
        },
        undefined,
        noRecipes,
      ),
    );

  it('answers the older handshake with the full identity, the capabilities and the instructions', async () => {
    expect(
      await result({
        method: 'initialize',
        params: { protocolVersion: '2025-11-25' },
      }),
    ).toEqual({
      protocolVersion: '2025-11-25',
      capabilities: CAPABILITIES,
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  });

  it('declares the MCP Apps extension in the handshake and in discovery, and no more than it does', async () => {
    const handshake = await result({ method: 'initialize' });
    const discovery = await result({ method: 'server/discover' });
    for (const reply of [handshake, discovery]) {
      expect(reply['capabilities']).toEqual({
        tools: {},
        resources: {},
        prompts: {},
        extensions: { 'io.modelcontextprotocol/ui': {} },
      });
    }
  });
});

/** The setup the refusal tests share. */
const someone = aUser({ id: 1, refresh_token_enc: null });
const neverRun: ToolRunner = async () => {
  throw new Error('the tool must not run');
};
const send = async (
  message: Record<string, unknown>,
  runTool: ToolRunner = neverRun,
) =>
  handleMcpMessage(
    someone,
    { jsonrpc: '2.0', id: 'q1', ...message },
    runTool,
    noRecipes,
  );

describe('handleMcpMessage — refusals', () => {
  it.each([
    { method: 'nope' },
    { method: 'resources/read', params: { uri: 'ui://nope' } },
    { method: 'tools/call', params: { name: 'nope' } },
  ])('echoes the request id on every error (%j)', async (message) => {
    expect(await send(message)).toMatchObject({ id: 'q1' });
  });

  it('answers a tool that is not advertised with -32602 and the tool names, without running anything', async () => {
    const reply = await send({
      method: 'tools/call',
      params: { name: 'wibble', arguments: {} },
    });
    expect(reply).toMatchObject({ error: { code: -32_602 } });
    const message = errorMessageFrom(reply);
    expect(message).toContain('Unknown tool: wibble');
    expect(message).toContain('list_recipes');
  });

  it.each([{}, { name: 7 }, { name: null }, undefined])(
    'answers a missing or non-text tool name the same way (%j)',
    async (params) => {
      expect(await send({ method: 'tools/call', params })).toMatchObject({
        error: { code: -32_602 },
      });
    },
  );

  it.each(['x', 5, [], null])(
    'answers arguments that are not an object with -32602, before running anything (%j)',
    async (args) => {
      const reply = await send({
        method: 'tools/call',
        params: { name: 'list_recipes', arguments: args },
      });
      expect(reply).toMatchObject({ error: { code: -32_602 } });
    },
  );

  it('runs a tool that is advertised, whatever its arguments are', async () => {
    const ran: unknown[] = [];
    const reply = await send(
      {
        method: 'tools/call',
        params: { name: 'list_recipes', arguments: { limit: 3 } },
      },
      async (_user, params) => {
        ran.push(params);
        return textResult('done');
      },
    );
    expect(reply).toMatchObject({ result: { content: [{ text: 'done' }] } });
    expect(ran).toEqual([{ name: 'list_recipes', arguments: { limit: 3 } }]);
  });

  it('maps an unknown tool reported by the tool code to -32602', async () => {
    const reply = await send(
      { method: 'tools/call', params: { name: 'list_recipes' } },
      async () => {
        throw new UnknownToolError('ghost');
      },
    );
    expect(reply).toMatchObject({
      id: 'q1',
      error: { code: -32_602, message: expect.stringContaining('ghost') },
    });
  });

  it('maps invalid arguments reported by the tool code to -32602, with what to fix', async () => {
    const reply = await send(
      { method: 'tools/call', params: { name: 'get_recipe' } },
      async () => {
        throw new InvalidToolArgumentsError([
          'Missing "name".',
          '"limit" must be a number.',
        ]);
      },
    );
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 'q1',
      error: {
        code: -32_602,
        message:
          'Invalid arguments for tool get_recipe: Missing "name". "limit" must be a number.',
        data: {
          tool: 'get_recipe',
          problems: ['Missing "name".', '"limit" must be a number.'],
        },
      },
    });
  });
});

describe('handleMcpMessage — tool errors and other faults', () => {
  it('answers arguments that do not fit the tool as an error result the model can read, not as a protocol error', async () => {
    const reply = await handleMcpMessage(
      someone,
      {
        jsonrpc: '2.0',
        id: 'q1',
        method: 'tools/call',
        params: { name: 'get_recipe', arguments: { limit: 5 } },
      },
      undefined,
      noRecipes,
    );
    expect(reply).not.toHaveProperty('error');
    expect(reply).toMatchObject({
      id: 'q1',
      result: {
        isError: true,
        content: [
          {
            type: 'text',
            text: expect.stringMatching(INVALID_ARGUMENTS_FOR),
          },
        ],
      },
    });
  });

  it('marks that error result complete for the newest revision, and still echoes the id', async () => {
    const reply = await handleMcpMessage(
      someone,
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'get_recipe', arguments: {} },
      },
      undefined,
      noRecipes,
    );
    expect(reply).toMatchObject({ id: 9, result: { isError: true } });
    const modern = await handleMcpMessage(
      someone,
      {
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'get_recipe',
          arguments: {},
          _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
        },
      },
      undefined,
      noRecipes,
    );
    expect(modern).toMatchObject({
      id: 9,
      result: { isError: true, resultType: 'complete' },
    });
  });

  it('repeats only the start of an absurdly long tool name', async () => {
    const reply = await send({
      method: 'tools/call',
      params: { name: 'x'.repeat(100_000) },
    });
    const message = errorMessageFrom(reply);
    expect(message.length).toBeLessThan(500);
  });

  it('answers any other fault with -32603 and no detail', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const reply = await send(
      { method: 'tools/call', params: { name: 'list_recipes' } },
      async () => {
        throw new Error('Google said: secret');
      },
    );
    expect(reply).toEqual({
      jsonrpc: '2.0',
      id: 'q1',
      error: { code: -32_603, message: 'Something went wrong on the server.' },
    });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it.each([{}, { uri: 5 }, { uri: null }, undefined])(
    'tells a view that is not there from a request with no address, and says which (%j)',
    async (params) => {
      expect(
        await send({ method: 'resources/read', params: { uri: 'ui://nope' } }),
      ).toEqual({
        jsonrpc: '2.0',
        id: 'q1',
        error: {
          code: -32_602,
          message: 'Resource not found',
          data: { uri: 'ui://nope' },
        },
      });
      expect(await send({ method: 'resources/read', params })).toMatchObject({
        error: { code: -32_602, message: expect.stringContaining('`uri`') },
      });
    },
  );

  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'does not take the names of things every object has for methods (%j)',
    async (method) => {
      expect(await send({ method })).toMatchObject({
        error: { code: -32_601 },
      });
    },
  );
});

describe('lists with more than one page, and lists with only one', () => {
  const list = async (
    params: Record<string, unknown> | undefined,
    method = 'resources/list',
    lister: RecipeLister = noRecipes,
  ) =>
    handleMcpMessage(
      someone,
      { jsonrpc: '2.0', id: 1, method, params },
      undefined,
      lister,
    );
  const resultOf = async (
    params: Record<string, unknown> | undefined,
    lister: RecipeLister,
  ): Promise<{
    resources: { uri: string; name: string }[];
    nextCursor?: string;
  }> =>
    ListResourcesResultSchema.parse(
      resultFrom(await list(params, 'resources/list', lister)),
    );
  const VIEWS = APP_RESOURCES.filter((r) => !r.legacy).length;

  it("lists the views, then the user's recipes, on the first page", async () => {
    const page = await resultOf(undefined, recipesNumbered(3));
    expect(page.resources).toHaveLength(VIEWS + 3);
    expect(page.resources.slice(VIEWS)).toEqual([
      { uri: 'recipe:///id0', name: 'Recipe 000', mimeType: 'text/plain' },
      { uri: 'recipe:///id1', name: 'Recipe 001', mimeType: 'text/plain' },
      { uri: 'recipe:///id2', name: 'Recipe 002', mimeType: 'text/plain' },
    ]);
    expect(page).not.toHaveProperty('nextCursor');
  });

  it('pages through more recipes than a page holds, listing every recipe once and the views once', async () => {
    const total = RESOURCE_PAGE_SIZE * 2 + 17;
    const lister = recipesNumbered(total);
    const first = await resultOf(undefined, lister);
    expect(first.resources).toHaveLength(VIEWS + RESOURCE_PAGE_SIZE);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await resultOf({ cursor: first.nextCursor }, lister);
    expect(second.resources).toHaveLength(RESOURCE_PAGE_SIZE);
    const third = await resultOf({ cursor: second.nextCursor }, lister);
    expect(third.resources).toHaveLength(17);
    expect(third).not.toHaveProperty('nextCursor');
    const uris = [first, second, third].flatMap((p) =>
      p.resources.map((r) => r.uri),
    );
    expect(new Set(uris).size).toBe(uris.length);
    expect(uris.filter((uri) => uri.startsWith('recipe:///'))).toHaveLength(
      total,
    );
  });

  it('asks the lister for one recipe more than a page, to know whether there is another', async () => {
    const lister = jest.fn<RecipeLister>(async () => []);
    await resultOf(undefined, lister);
    expect(lister).toHaveBeenCalledWith(someone, 0, RESOURCE_PAGE_SIZE + 1);
  });

  it('still lists the views when the recipes cannot be read, and logs why', async () => {
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    const page = await resultOf(undefined, async () => {
      throw new Error('D1 is down');
    });
    expect(page.resources).toHaveLength(VIEWS);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });

  it.each([
    ['not base64', '!!!'],
    ['base64 of something else', btoa('x')],
    ['a negative position', btoa('recipes:-1')],
    ['a position that is not a number', btoa('recipes:abc')],
    ['not text', 5],
  ])('refuses a resources cursor that is %s', async (_why, cursor) => {
    expect(await list({ cursor })).toMatchObject({ error: { code: -32_602 } });
  });

  it.each(['tools/list', 'prompts/list', 'resources/templates/list'])(
    'refuses a cursor on %s, which has one page and issues no cursors',
    async (method) => {
      for (const cursor of ['abc', 5, {}]) {
        expect(await list({ cursor }, method)).toMatchObject({
          error: { code: -32_602, message: 'Invalid cursor' },
        });
      }
    },
  );

  it.each(['tools/list', 'prompts/list', 'resources/templates/list'])(
    'treats an absent, null or empty cursor on %s as the start',
    async (method) => {
      for (const params of [undefined, {}, { cursor: null }, { cursor: '' }]) {
        expect(await list(params, method)).toHaveProperty('result');
      }
    },
  );

  it.each([undefined, { cursor: null }, { cursor: '' }])(
    'treats an absent, null or empty cursor on resources/list as the start (%j)',
    async (params) => {
      expect(await list(params)).toHaveProperty('result');
    },
  );
});

describe('every reply parses with the SDK’s own schema for its method', () => {
  const MODERN = {
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
  };
  const resultOf = async (
    method: string,
    params: Record<string, unknown> | undefined,
  ) => {
    const reply = await handleMcpMessage(
      someone,
      { jsonrpc: '2.0', id: 1, method, params },
      undefined,
      recipesNumbered(2),
    );
    if (!reply || !('result' in reply)) {
      throw new Error(`expected a result, got ${JSON.stringify(reply)}`);
    }
    return reply.result;
  };
  const CASES = [
    ['tools/list', undefined, ListToolsResultSchema],
    ['resources/list', undefined, ListResourcesResultSchema],
    ['resources/templates/list', undefined, ListResourceTemplatesResultSchema],
    ['prompts/list', undefined, ListPromptsResultSchema],
    ['prompts/get', { name: 'what-should-i-cook' }, GetPromptResultSchema],
    ['resources/read', { uri: FIRST_VIEW }, ReadResourceResultSchema],
  ] as const;

  it.each(CASES)(
    '%s, to an older and to the newest client',
    async (method, params, schema) => {
      for (const extra of [{}, MODERN]) {
        const result = await resultOf(method, { ...params, ...extra });
        const parsed = schema.safeParse(result);
        expect({
          method,
          problems: parsed.success ? [] : parsed.error.issues,
        }).toEqual({ method, problems: [] });
      }
    },
  );

  it.each(TOOLS.map((tool) => [tool.name] as const))(
    'a call of %s, with no arguments or with one it does not take',
    async (name) => {
      const bare = await call(
        name,
        {},
        folder({ 'Pancakes.cook': PANCAKES }),
        fakeServices(),
      );
      const refused = await call(
        name,
        { surely_not_an_argument: 1 },
        folder(),
        fakeServices(),
      );
      for (const result of [bare, refused]) {
        const parsed = CallToolResultSchema.safeParse(result);
        expect({
          name,
          problems: parsed.success ? [] : parsed.error.issues,
        }).toEqual({ name, problems: [] });
      }
    },
  );
});

describe('isAdvertisedTool', () => {
  it.each(['nope', '', 'LIST_RECIPES', 5, null, undefined])(
    'is true for the tools in the catalogue and nothing else (%j)',
    (other) => {
      for (const tool of TOOLS) {
        expect(isAdvertisedTool(tool.name)).toBe(true);
      }
      expect(isAdvertisedTool(other)).toBe(false);
    },
  );
});
