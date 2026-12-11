import { describe, expect, it } from '@jest/globals';

import {
  SCOPE_READ,
  SCOPE_WRITE,
  hasScope,
  normaliseScope,
  scopeForMessage,
  scopeForTool,
} from '@/domain/modules/oauth';
import type { ToolScopes } from '@/domain/modules/oauth';

/** A small real set of tools: two that only look and two that change something. */
const TOOLS = new Map([
  ['find_recipes', SCOPE_READ],
  ['get_recipe', SCOPE_READ],
  ['add_recipe', SCOPE_WRITE],
  ['tag_recipe', SCOPE_WRITE],
]);
const tools: ToolScopes = { scopeOf: (name) => TOOLS.get(name) };
const READ_ONLY_TOOLS = ['find_recipes', 'get_recipe'];
const WRITE_TOOLS = ['add_recipe', 'tag_recipe'];
const [READ_TOOL = ''] = READ_ONLY_TOOLS;
const [WRITE_TOOL = ''] = WRITE_TOOLS;

describe('normaliseScope', () => {
  it('grants everything supported when nothing is asked for', () => {
    expect(normaliseScope(undefined)).toEqual([SCOPE_READ, SCOPE_WRITE]);
    expect(normaliseScope('  ')).toEqual([SCOPE_READ, SCOPE_WRITE]);
  });

  it('grants only what was asked for', () => {
    expect(normaliseScope(SCOPE_READ)).toEqual([SCOPE_READ]);
  });

  it('drops unknown scopes but keeps the known ones', () => {
    expect(normaliseScope(`${SCOPE_READ} admin offline_access`)).toEqual([
      SCOPE_READ,
    ]);
  });

  it('returns nothing when only unknown scopes are asked for', () => {
    expect(normaliseScope('admin')).toEqual([]);
    expect(normaliseScope('admin offline_access')).toEqual([]);
  });

  it('ignores offline_access: it alone is the same as asking for nothing', () => {
    expect(normaliseScope('offline_access')).toEqual([SCOPE_READ, SCOPE_WRITE]);
    expect(normaliseScope(`${SCOPE_READ} offline_access`)).toEqual([
      SCOPE_READ,
    ]);
  });
});

describe('hasScope', () => {
  it('lets write cover read but not the other way round', () => {
    expect(hasScope([SCOPE_WRITE], SCOPE_READ)).toBe(true);
    expect(hasScope([SCOPE_READ], SCOPE_WRITE)).toBe(false);
  });

  it('is false with no scopes', () => {
    expect(hasScope([], SCOPE_READ)).toBe(false);
  });
});

describe('scopeForTool', () => {
  it.each(READ_ONLY_TOOLS)('needs only read for viewing tools (%j)', (tool) => {
    expect(READ_ONLY_TOOLS).not.toHaveLength(0);
    expect(scopeForTool(tool, tools)).toBe(SCOPE_READ);
  });

  it('needs write for anything that changes data, including unknown tools', () => {
    expect(WRITE_TOOLS).not.toHaveLength(0);
    for (const tool of WRITE_TOOLS) {
      expect(scopeForTool(tool, tools)).toBe(SCOPE_WRITE);
    }
    expect(scopeForTool('not_a_known_tool', tools)).toBe(SCOPE_WRITE);
  });
});

describe('scopeForMessage', () => {
  it('uses the tool being called', () => {
    expect(
      scopeForMessage(
        { method: 'tools/call', params: { name: READ_TOOL } },
        tools,
      ),
    ).toBe(SCOPE_READ);
    expect(
      scopeForMessage(
        { method: 'tools/call', params: { name: WRITE_TOOL } },
        tools,
      ),
    ).toBe(SCOPE_WRITE);
  });

  it('treats a tool call with no name as a write', () => {
    expect(scopeForMessage({ method: 'tools/call', params: {} }, tools)).toBe(
      SCOPE_WRITE,
    );
  });

  it('needs only read for the handshake and listings', () => {
    expect(scopeForMessage({ method: 'initialize' }, tools)).toBe(SCOPE_READ);
    expect(scopeForMessage({ method: 'tools/list' }, tools)).toBe(SCOPE_READ);
  });
});
