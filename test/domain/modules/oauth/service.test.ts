import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import {
  ClientDescriber,
  MAX_DISPLAY_NAME_LENGTH,
  NEUTRAL_CLIENT_NAME,
  PurgeSchedule,
  ResourceMetadata,
  SCOPE_READ,
  SCOPE_TEXT,
  SCOPE_WRITE,
  ScopePolicy,
  SecurityLog,
} from '@/domain/modules/oauth';
import urls from '../../../fixtures/insecure-urls.json' with { type: 'json' };
import type { SecurityEvent, ToolScopes } from '@/domain/modules/oauth';

const schedule = new PurgeSchedule();
const scopes = new ScopePolicy();
const log = new SecurityLog();
const resource = new ResourceMetadata();
const describer = new ClientDescriber();

const sweeps = () => ({
  purgeOAuth: jest.fn(async () => undefined),
  purgeRateLimits: jest.fn(async () => undefined),
});

describe('sweepSometimes', () => {
  it('does nothing for most requests', () => {
    const s = sweeps();
    const run = jest.fn();
    expect(schedule.sweepSometimes(s, run, 0.5)).toBe(false);
    expect(run).not.toHaveBeenCalled();
    expect(s.purgeOAuth).not.toHaveBeenCalled();
  });

  it('starts both clean-ups in the background for the lucky one', async () => {
    const s = sweeps();
    const run = jest.fn();
    expect(schedule.sweepSometimes(s, run, 0)).toBe(true);
    expect(run).toHaveBeenCalledTimes(1);
    await run.mock.calls[0]?.[0];
    expect(s.purgeOAuth).toHaveBeenCalledTimes(1);
    expect(s.purgeRateLimits).toHaveBeenCalledTimes(1);
  });
});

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
    expect(scopes.normalise(undefined)).toEqual([SCOPE_READ, SCOPE_WRITE]);
    expect(scopes.normalise('  ')).toEqual([SCOPE_READ, SCOPE_WRITE]);
  });

  it('grants only what was asked for', () => {
    expect(scopes.normalise(SCOPE_READ)).toEqual([SCOPE_READ]);
  });

  it('drops unknown scopes but keeps the known ones', () => {
    expect(scopes.normalise(`${SCOPE_READ} admin offline_access`)).toEqual([
      SCOPE_READ,
    ]);
  });

  it('returns nothing when only unknown scopes are asked for', () => {
    expect(scopes.normalise('admin')).toEqual([]);
    expect(scopes.normalise('admin offline_access')).toEqual([]);
  });

  it('ignores offline_access: it alone is the same as asking for nothing', () => {
    expect(scopes.normalise('offline_access')).toEqual([
      SCOPE_READ,
      SCOPE_WRITE,
    ]);
    expect(scopes.normalise(`${SCOPE_READ} offline_access`)).toEqual([
      SCOPE_READ,
    ]);
  });
});

describe('hasScope', () => {
  it('lets write cover read but not the other way round', () => {
    expect(scopes.has([SCOPE_WRITE], SCOPE_READ)).toBe(true);
    expect(scopes.has([SCOPE_READ], SCOPE_WRITE)).toBe(false);
  });

  it('is false with no scopes', () => {
    expect(scopes.has([], SCOPE_READ)).toBe(false);
  });
});

describe('scopeForTool', () => {
  it.each(READ_ONLY_TOOLS)('needs only read for viewing tools (%j)', (tool) => {
    expect(READ_ONLY_TOOLS).not.toHaveLength(0);
    expect(scopes.forTool(tool, tools)).toBe(SCOPE_READ);
  });

  it('needs write for anything that changes data, including unknown tools', () => {
    expect(WRITE_TOOLS).not.toHaveLength(0);
    for (const tool of WRITE_TOOLS) {
      expect(scopes.forTool(tool, tools)).toBe(SCOPE_WRITE);
    }
    expect(scopes.forTool('not_a_known_tool', tools)).toBe(SCOPE_WRITE);
  });
});

describe('scopeForMessage', () => {
  it('uses the tool being called', () => {
    expect(
      scopes.forMessage(
        { method: 'tools/call', params: { name: READ_TOOL } },
        tools,
      ),
    ).toBe(SCOPE_READ);
    expect(
      scopes.forMessage(
        { method: 'tools/call', params: { name: WRITE_TOOL } },
        tools,
      ),
    ).toBe(SCOPE_WRITE);
  });

  it('treats a tool call with no name as a write', () => {
    expect(scopes.forMessage({ method: 'tools/call', params: {} }, tools)).toBe(
      SCOPE_WRITE,
    );
  });

  it('needs only read for the handshake and listings', () => {
    expect(scopes.forMessage({ method: 'initialize' }, tools)).toBe(SCOPE_READ);
    expect(scopes.forMessage({ method: 'tools/list' }, tools)).toBe(SCOPE_READ);
  });
});

describe('logSecurityEvent', () => {
  let info: jest.SpiedFunction<typeof console.info>;
  let warn: jest.SpiedFunction<typeof console.warn>;

  beforeEach(() => {
    info = jest.spyOn(console, 'info').mockImplementation(() => {});
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    info.mockRestore();
    warn.mockRestore();
  });

  it('writes one JSON line with the event first and then its fields', () => {
    log.record('oauth.grant_created', { grantId: 'g', userId: 7 });
    expect(info).toHaveBeenCalledWith(
      '{"event":"oauth.grant_created","grantId":"g","userId":7}',
    );
  });

  it.each<SecurityEvent>([
    'oauth.refresh_reuse_detected',
    'oauth.code_replay_detected',
    'oauth.rate_limited',
    'oauth.invalid_client',
  ])(
    'writes %s as a warning, so an alert can watch the warnings alone',
    (event) => {
      log.record(event);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(JSON.stringify({ event }));
      expect(info).not.toHaveBeenCalled();
    },
  );

  it.each<SecurityEvent>([
    'oauth.grant_created',
    'oauth.consent_denied',
    'oauth.grant_revoked',
    'oauth.refresh_grace_retry',
    'oauth.scope_narrowed',
  ])('writes %s as information', (event) => {
    log.record(event);
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(JSON.stringify({ event }));
    expect(warn).not.toHaveBeenCalled();
  });

  it('cannot be fooled by a hostile value: it stays one line of valid JSON', () => {
    log.record('oauth.invalid_client', {
      clientId: 'x"}\n{"event":"oauth.grant_created',
    });
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({ event: 'oauth.invalid_client' });
  });
});

const ORIGIN = 'https://site.example';

describe('resource and issuer', () => {
  it('names the MCP endpoint as the resource', () => {
    expect(resource.resourceUri(ORIGIN)).toBe(`${ORIGIN}/mcp`);
  });

  it('accepts the resource with or without a trailing slash, nothing else', () => {
    expect(resource.isOurResource(`${ORIGIN}/mcp`, ORIGIN)).toBe(true);
    expect(resource.isOurResource(`${ORIGIN}/mcp/`, ORIGIN)).toBe(true);
    expect(resource.isOurResource(`${ORIGIN}/api/other`, ORIGIN)).toBe(false);
    expect(resource.isOurResource('https://evil.example/mcp', ORIGIN)).toBe(
      false,
    );
  });

  it('accepts an upper-case scheme or host, which is the same address', () => {
    expect(resource.isOurResource('HTTPS://Site.Example/mcp', ORIGIN)).toBe(
      true,
    );
    expect(resource.isOurResource('https://SITE.EXAMPLE/mcp/', ORIGIN)).toBe(
      true,
    );
  });

  it('refuses a resource with a query or fragment, another scheme or port, or no URL at all', () => {
    expect(resource.isOurResource(`${ORIGIN}/mcp?x=1`, ORIGIN)).toBe(false);
    expect(resource.isOurResource(`${ORIGIN}/mcp#frag`, ORIGIN)).toBe(false);
    expect(resource.isOurResource(urls.siteExampleMcp, ORIGIN)).toBe(false);
    expect(
      resource.isOurResource('https://site.example:8443/mcp', ORIGIN),
    ).toBe(false);
    expect(resource.isOurResource('not a url', ORIGIN)).toBe(false);
    expect(resource.isOurResource(`${ORIGIN}/mcp/extra`, ORIGIN)).toBe(false);
  });
});

describe('isProtectedResourcePath', () => {
  it('answers for the bare well-known path and for the MCP endpoint path', () => {
    expect(resource.isProtectedResourcePath(undefined)).toBe(true);
    expect(resource.isProtectedResourcePath([])).toBe(true);
    expect(resource.isProtectedResourcePath(['mcp'])).toBe(true);
  });

  it('has no document for any other path', () => {
    expect(resource.isProtectedResourcePath(['anything'])).toBe(false);
    expect(resource.isProtectedResourcePath(['api'])).toBe(false);
    expect(resource.isProtectedResourcePath(['mcp', 'more'])).toBe(false);
    expect(resource.isProtectedResourcePath(['api', 'other'])).toBe(false);
  });
});

describe('protectedResourceMetadata', () => {
  it('names as its authorization server the issuer Better Auth puts in its metadata', () => {
    const metadata = resource.protectedResource(ORIGIN);
    expect(metadata.resource).toBe(`${ORIGIN}/mcp`);
    expect(metadata.authorization_servers).toEqual([`${ORIGIN}/api/auth`]);
    expect(metadata.authorization_servers).toEqual([resource.issuerOf(ORIGIN)]);
    expect(metadata.bearer_methods_supported).toEqual(['header']);
  });
});

describe('wwwAuthenticate', () => {
  it('points an unauthenticated client at the metadata and asks for all scopes', () => {
    const header = resource.wwwAuthenticate(ORIGIN);
    expect(header).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    expect(header).toContain(`scope="${SCOPE_READ} ${SCOPE_WRITE}"`);
    expect(header.startsWith('Bearer ')).toBe(true);
  });

  it('reports an error and the scope an operation needs', () => {
    const header = resource.wwwAuthenticate(ORIGIN, {
      error: 'insufficient_scope',
      scope: SCOPE_WRITE,
    });
    expect(header).toContain('error="insufficient_scope"');
    expect(header).toContain(`scope="${SCOPE_WRITE}"`);
  });
});

describe('sanitiseDisplayName', () => {
  it('keeps an ordinary name', () => {
    expect(describer.sanitiseName('Claude Desktop', 'x')).toBe(
      'Claude Desktop',
    );
  });

  it('strips bidi overrides and isolates', () => {
    // U+202E RIGHT-TO-LEFT OVERRIDE would make "Claude" read backwards.
    expect(describer.sanitiseName('‮Claude‬', 'x')).toBe('Claude');
    expect(describer.sanitiseName('Cl⁦au⁩de', 'x')).toBe('Claude');
  });

  it('strips zero-width characters, the BOM and tag characters', () => {
    expect(describer.sanitiseName('Cl​aude‍﻿', 'x')).toBe('Claude');
    expect(describer.sanitiseName('Claude\u{E0041}\u{E0042}', 'x')).toBe(
      'Claude',
    );
  });

  it('strips control characters', () => {
    expect(describer.sanitiseName('Cla\u0000ude\u0007\u007F', 'x')).toBe(
      'Claude',
    );
  });

  it('collapses whitespace, line breaks included', () => {
    expect(describer.sanitiseName('  Claude \n\n  Desktop\t', 'x')).toBe(
      'Claude Desktop',
    );
    expect(describer.sanitiseName('A\u2028B\u2029C', 'x')).toBe('A B C');
  });

  it('normalises look-alike forms to the plain letters', () => {
    expect(describer.sanitiseName('Ｃｌａｕｄｅ', 'x')).toBe('Claude');
  });

  it('caps the length without cutting a character in half', () => {
    const long = describer.sanitiseName('x'.repeat(500), 'x');
    expect(long).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    const emoji = describer.sanitiseName('\u{1F372}'.repeat(150), 'x');
    expect(emoji.match(/./gsu)).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    expect(emoji.includes('�')).toBe(false);
  });

  it('falls back when nothing readable is left or the input is not text', () => {
    expect(describer.sanitiseName('', 'fallback')).toBe('fallback');
    expect(describer.sanitiseName(' '.repeat(3), 'fallback')).toBe('fallback');
    expect(describer.sanitiseName('​‮', 'fallback')).toBe('fallback');
    expect(describer.sanitiseName(undefined, 'fallback')).toBe('fallback');
    expect(describer.sanitiseName(42, 'fallback')).toBe('fallback');
  });

  it('leaves markup as text for the renderer to escape', () => {
    expect(describer.sanitiseName('<img src=x onerror=alert(1)>', 'x')).toBe(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('has a neutral label for an unnamed app', () => {
    expect(NEUTRAL_CLIENT_NAME).toBe('An unnamed app');
  });
});

describe('clientIdentity', () => {
  it('identifies a metadata-document client by the host of its client_id', () => {
    expect(
      describer.identify({
        clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
        kind: 'cimd',
      }),
    ).toEqual({ kind: 'domain', domain: 'claude.ai' });
  });

  it('keeps a non-default port in the domain', () => {
    expect(
      describer.identify({
        clientId: 'https://app.example:8443/c.json',
        kind: 'cimd',
      }),
    ).toEqual({ kind: 'domain', domain: 'app.example:8443' });
  });

  it('calls a registered client unverified', () => {
    expect(describer.identify({ clientId: 'dcr_abc', kind: 'dcr' })).toEqual({
      kind: 'unverified',
    });
  });

  it('calls a metadata client with an unreadable id unverified', () => {
    expect(describer.identify({ clientId: 'not a url', kind: 'cimd' })).toEqual(
      {
        kind: 'unverified',
      },
    );
  });
});

describe('describeScopes', () => {
  it('puts each scope in plain words and shows an unknown one as it is', () => {
    expect(
      describer.describeScopes([SCOPE_READ, SCOPE_WRITE, 'other']),
    ).toEqual([SCOPE_TEXT[SCOPE_READ], SCOPE_TEXT[SCOPE_WRITE], 'other']);
  });
});
