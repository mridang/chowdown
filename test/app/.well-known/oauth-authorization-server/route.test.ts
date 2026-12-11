import { describe, expect, it } from '@jest/globals';

import { OPTIONS } from '@/app/.well-known/oauth-authorization-server/route';

describe('OPTIONS /.well-known/oauth-authorization-server', () => {
  it('answers the CORS preflight with 204', () => {
    expect(OPTIONS().status).toBe(204);
  });
});
