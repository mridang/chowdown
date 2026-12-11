import { describe, expect, it, jest } from '@jest/globals';

import { installFakeTracing } from '../../fixtures/observability/fake-tracing';

import { aUser } from '../../fixtures/user';
import type { McpAuthDeps, VerifiedClaims } from '@/domain/mcp/auth';

const tracing = installFakeTracing();
const { authenticateMcpRequest } = await import('@/domain/mcp/auth');

const ORIGIN = 'https://chowdown.test';
const user = aUser({ id: 7 });
const GOOD_TOKEN = 'eyJhbGc.eyJzdWIi.c2ln';

const withToken = (token?: string) =>
  new Request(`${ORIGIN}/mcp`, {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

/** The claims a verified token of this person carries. */
const CLAIMS: VerifiedClaims = {
  sub: 'sign-in-user-7',
  azp: 'client-1',
  scope: 'recipes:read recipes:write',
};

/** Fake collaborators that know one good token, for one person. */
function deps(overrides: Partial<McpAuthDeps> = {}): McpAuthDeps {
  return {
    verify: async (request) =>
      request.headers.get('authorization') === `Bearer ${GOOD_TOKEN}`
        ? CLAIMS
        : undefined,
    findUser: async (subject) => (subject === CLAIMS.sub ? user : undefined),
    ...overrides,
  };
}

describe('authenticateMcpRequest — error context', () => {
  it('names the user and the client for a good token, never the token', async () => {
    tracing.reset();
    await authenticateMcpRequest(withToken(GOOD_TOKEN), ORIGIN, () => deps());
    expect(tracing.attributes).toEqual({
      'user.id': 7,
      'auth.method': 'mcp',
      'auth.client_id': 'client-1',
    });
    expect(JSON.stringify(tracing.attributes)).not.toContain(GOOD_TOKEN);
  });

  it('names no one for a token that is turned away', async () => {
    tracing.reset();
    await authenticateMcpRequest(withToken('bad.not.here'), ORIGIN, () =>
      deps(),
    );
    expect(tracing.attributes).toEqual({});
  });
});

describe('authenticateMcpRequest', () => {
  it('does not even open the database when no token was sent', async () => {
    const open = jest.fn(() => deps());
    expect(await authenticateMcpRequest(withToken(), ORIGIN, open)).toEqual({
      kind: 'no-token',
    });
    expect(open).not.toHaveBeenCalled();
  });

  it('gives back the user and the scopes the person approved for a good token', async () => {
    expect(
      await authenticateMcpRequest(withToken(GOOD_TOKEN), ORIGIN, () => deps()),
    ).toEqual({
      kind: 'ok',
      user,
      scope: ['recipes:read', 'recipes:write'],
    });
  });

  it('asks the verifier about the MCP server of this origin', async () => {
    const verify = jest.fn(deps().verify);
    await authenticateMcpRequest(withToken(GOOD_TOKEN), ORIGIN, () =>
      deps({ verify }),
    );
    expect(verify).toHaveBeenCalledWith(
      expect.any(Request),
      'https://chowdown.test/mcp',
    );
  });

  it('treats a token the verifier rejects as invalid', async () => {
    expect(
      await authenticateMcpRequest(withToken('bad.not.here'), ORIGIN, () =>
        deps(),
      ),
    ).toEqual({ kind: 'invalid-token' });
  });

  it('turns away a token that is not shaped like a JWT without verifying it', async () => {
    const verify = jest.fn(deps().verify);
    expect(
      await authenticateMcpRequest(withToken('nonsense'), ORIGIN, () =>
        deps({ verify }),
      ),
    ).toEqual({ kind: 'invalid-token' });
    expect(verify).not.toHaveBeenCalled();
  });

  it('treats a token whose person has gone as invalid', async () => {
    expect(
      await authenticateMcpRequest(withToken(GOOD_TOKEN), ORIGIN, () =>
        deps({ findUser: async () => undefined }),
      ),
    ).toEqual({ kind: 'invalid-token' });
  });

  it('treats claims without a subject as invalid', async () => {
    expect(
      await authenticateMcpRequest(withToken(GOOD_TOKEN), ORIGIN, () =>
        deps({ verify: async () => ({ scope: 'recipes:read' }) }),
      ),
    ).toEqual({ kind: 'invalid-token' });
  });
});
