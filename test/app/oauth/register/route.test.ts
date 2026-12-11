import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { POST } from '@/app/oauth/register/route';
import { openWorld, ORIGIN } from '../../api/world';
import type { World } from '../../api/world';

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

/** An anonymous registration as a native client sends it, with no application_type. */
function registration(body: Readonly<Record<string, unknown>>): Request {
  return new Request(`${ORIGIN}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /oauth/register', () => {
  it('registers a loopback client that omits application_type', async () => {
    const res = await POST(
      registration({
        client_name: 'native client',
        redirect_uris: ['http://localhost:9999/cb'],
      }),
    );
    expect(res.status).toBe(201);
  });
});
