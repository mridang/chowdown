import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { OPTIONS, POST } from '@/app/oauth/token/route';
import { openWorld, ORIGIN } from '../../api/world';
import type { World } from '../../api/world';

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

describe('OPTIONS /oauth/token', () => {
  it('answers the CORS preflight with 204 and the CORS headers', () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});

describe('POST /oauth/token', () => {
  it('opens its answer to browsers, refusals included', async () => {
    const res = await POST(
      new Request(`${ORIGIN}/oauth/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://client.example',
        },
        body: 'grant_type=authorization_code&code=unknown&client_id=unknown',
      }),
    );
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});
