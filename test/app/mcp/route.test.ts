import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { DELETE, GET, OPTIONS, POST } from '@/app/mcp/route';
import {
  installCloudflareContext,
  sqliteD1,
} from '../../fixtures/db/sqlite-d1';
import { APP_MIGRATIONS } from '../../fixtures/db/migrations';
import type { DatabaseSync } from 'node:sqlite';

const ORIGIN = 'https://app.test';
const URL = `${ORIGIN}/mcp`;
const OTHER = 'https://evil.example';

/** Every migration, in order: the route reads users, grants and rate-limit counters. */
const MIGRATIONS = APP_MIGRATIONS;

let raw: DatabaseSync;
let restore: () => void;

beforeEach(() => {
  const made = sqliteD1(...MIGRATIONS);
  raw = made.raw;
  restore = installCloudflareContext(made.d1);
  // Minting a token logs a security event; keep the test output clean.
  jest.spyOn(console, 'info').mockImplementation(() => undefined);
  raw
    .prepare(
      'INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (7, ?, ?, ?, ?)',
    )
    .run('sub-7', 'someone@example.com', '2026-01-01', '2026-01-01');
});

afterEach(() => {
  restore();
  jest.restoreAllMocks();
});

/** A request to the endpoint. */
const request = (
  method: string,
  headers: Record<string, string> = {},
  body?: string,
) => new Request(URL, { method, headers, body });

/** A JSON-RPC message as a request body. */
const rpc = (method: string, params?: Record<string, unknown>) =>
  JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });

/** The headers of a signed-in caller. */
const bearer = (token: string, extra: Record<string, string> = {}) => ({
  authorization: `Bearer ${token}`,
  ...extra,
});

describe('OPTIONS /mcp', () => {
  it('answers a preflight from an allowed origin with 204 and echoes the origin', async () => {
    const res = await OPTIONS(
      request('OPTIONS', { origin: 'https://claude.ai' }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'https://claude.ai',
    );
    expect(res.headers.get('access-control-allow-headers')).toContain(
      'MCP-Protocol-Version',
    );
    expect(res.headers.get('access-control-allow-methods')).toContain('DELETE');
    expect(res.headers.get('allow')).toBe('POST, OPTIONS');
  });

  it('echoes the headers the preflight asks for', async () => {
    const res = await OPTIONS(
      request('OPTIONS', {
        origin: 'https://claude.ai',
        'access-control-request-headers': 'authorization, mcp-param-region',
      }),
    );
    expect(res.headers.get('access-control-allow-headers')).toBe(
      'authorization, mcp-param-region',
    );
  });

  it('refuses a preflight from an origin we do not know', async () => {
    const res = await OPTIONS(request('OPTIONS', { origin: OTHER }));
    expect(res.status).toBe(403);
    expect(await res.json<{ error: { code: number } }>()).toHaveProperty(
      'error.code',
      -32_600,
    );
  });
});

describe('without a token', () => {
  it.each([
    ['POST', POST],
    ['GET', GET],
    ['DELETE', DELETE],
  ])('answers %s with the 401 that starts sign-in', async (method, handler) => {
    const res = await handler(request(method));
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate');
    expect(challenge).toContain(
      'resource_metadata="https://app.test/.well-known/oauth-protected-resource/mcp"',
    );
    expect(challenge).not.toContain('invalid_token');
    expect(await res.json()).toMatchObject({
      id: null,
      error: { code: -32_600 },
    });
  });

  it('turns away an unknown origin before it asks for a token', async () => {
    const res = await POST(request('POST', { origin: OTHER }, '{}'));
    expect(res.status).toBe(403);
    expect(res.headers.get('www-authenticate')).toBeNull();
  });
});

describe('with a token that is not good', () => {
  it.each([
    ['a made-up string', 'nonsense'],
    ['a well-formed token nobody issued', `cdn_at_${'A'.repeat(43)}`],
  ])(
    'answers %s with a 401 that says the token is invalid',
    async (_n, token) => {
      const res = await POST(request('POST', bearer(token), rpc('ping')));
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toContain(
        'error="invalid_token"',
      );
    },
  );

  it('does not read the database for a token that cannot be one of ours', async () => {
    const spy = jest.spyOn(raw, 'prepare');
    const res = await POST(request('POST', bearer('nonsense'), rpc('ping')));
    expect(res.status).toBe(401);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
