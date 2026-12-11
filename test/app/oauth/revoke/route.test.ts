import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { OPTIONS } from '@/app/oauth/revoke/route';
import { openWorld } from '../../api/world';
import type { World } from '../../api/world';

let world: World;

beforeEach(() => {
  world = openWorld();
});

afterEach(async () => world.close());

describe('OPTIONS /oauth/revoke', () => {
  it('answers the CORS preflight with 204 and the CORS headers', () => {
    const res = OPTIONS();
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });
});
