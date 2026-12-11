import { describe, expect, it, jest } from '@jest/globals';

import { forwardTo } from '@/domain/modules/identity/legacy-paths';

describe('forwardTo', () => {
  it('sends the request under the auth base path, keeping the query', async () => {
    const handler = jest.fn(async (_request: Request) => new Response('ok'));
    await forwardTo(
      handler,
      new Request('https://app.test/oauth/token?x=1', { method: 'POST' }),
      '/oauth2/token',
    );
    const [forwarded] = handler.mock.calls[0] ?? [];
    expect(forwarded?.url).toBe('https://app.test/api/auth/oauth2/token?x=1');
    expect(forwarded?.method).toBe('POST');
  });

  it('keeps the headers and the body of the request', async () => {
    const handler = jest.fn(async (_request: Request) => new Response('ok'));
    await forwardTo(
      handler,
      new Request('https://app.test/oauth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"client_name":"x"}',
      }),
      '/oauth2/register',
    );
    const [forwarded] = handler.mock.calls[0] ?? [];
    expect(forwarded?.headers.get('content-type')).toBe('application/json');
    expect(await forwarded?.text()).toBe('{"client_name":"x"}');
  });

  it('returns what the handler answers', async () => {
    const answer = await forwardTo(
      async () => new Response('from auth', { status: 201 }),
      new Request('https://app.test/oauth/revoke', { method: 'POST' }),
      '/oauth2/revoke',
    );
    expect(answer.status).toBe(201);
    expect(await answer.text()).toBe('from auth');
  });
});
