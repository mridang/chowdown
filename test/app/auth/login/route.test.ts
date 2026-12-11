import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { GET } from '@/app/auth/login/route';
import { GOOGLE_CALLBACK_PATH } from '@/domain/auth/app';
import { SITE_URL } from '@/domain/site';
import { appRequest } from '../../../domain/auth/auth-test-kit';
import { openWorld } from '../../api/world';
import type { World } from '../../api/world';

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

describe('GET /auth/login', () => {
  it('sends the browser to Google with the registered callback address', async () => {
    const res = await GET(appRequest('GET', '/auth/login'));
    const location = new URL(res.headers.get('location') ?? '');
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('redirect_uri')).toBe(
      `${SITE_URL}${GOOGLE_CALLBACK_PATH}`,
    );
  });

  it('answers with the Better Auth state cookie on the way to Google', async () => {
    const res = await GET(appRequest('GET', '/auth/login'));
    expect(res.headers.getSetCookie().join(';')).toContain('state');
  });

  it('refuses with a problem when the server is not set up for sign-in', async () => {
    const installed = Reflect.get(
      globalThis,
      Symbol.for('__cloudflare-context__'),
    ) as { env: Record<string, unknown> };
    const saved = installed.env['SESSION_SECRET'];
    installed.env['SESSION_SECRET'] = '';
    try {
      const res = await GET(appRequest('GET', '/auth/login'));
      expect(res.status).toBe(503);
    } finally {
      installed.env['SESSION_SECRET'] = saved;
    }
  });
});
