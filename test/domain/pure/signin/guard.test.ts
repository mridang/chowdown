import { describe, expect, it } from '@jest/globals';

import { RequestGuard } from '@/domain/pure/signin';
import { appRequest } from '../../../fixtures/auth-test-kit';

const guard = new RequestGuard();

describe('RequestGuard.crossSiteRefusal', () => {
  it('lets a request from our own pages through', () => {
    expect(
      guard.crossSiteRefusal(
        appRequest('DELETE', '/x', {
          headers: { 'sec-fetch-site': 'same-origin' },
        }),
      ),
    ).toBeUndefined();
    expect(guard.crossSiteRefusal(appRequest('DELETE', '/x'))).toBeUndefined();
  });

  it('refuses one from another site with a 403 refusal', () => {
    expect(
      guard.crossSiteRefusal(
        appRequest('DELETE', '/x', {
          headers: { 'sec-fetch-site': 'cross-site' },
        }),
      ),
    ).toEqual({
      type: '/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Cross-site requests are not allowed.',
    });
  });
});

const ORIGIN = 'https://chowdown.example';
const headers = (h: Record<string, string>) => new Headers(h);

describe('RequestGuard.isSameOriginPost', () => {
  it('accepts a post the browser marks same-origin, even with Origin: null', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'same-origin', origin: 'null' }),
        ORIGIN,
      ),
    ).toBe(true);
  });

  it('refuses cross-site and same-site-but-different-origin posts', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'cross-site' }),
        ORIGIN,
      ),
    ).toBe(false);
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'same-site' }),
        ORIGIN,
      ),
    ).toBe(false);
  });

  it('trusts Sec-Fetch-Site over a forged-looking Origin', () => {
    expect(
      guard.isSameOriginPost(
        headers({ 'sec-fetch-site': 'cross-site', origin: ORIGIN }),
        ORIGIN,
      ),
    ).toBe(false);
  });

  it('falls back to Origin when the browser sends no Sec-Fetch-Site', () => {
    expect(guard.isSameOriginPost(headers({ origin: ORIGIN }), ORIGIN)).toBe(
      true,
    );
    expect(
      guard.isSameOriginPost(
        headers({ origin: 'https://evil.example' }),
        ORIGIN,
      ),
    ).toBe(false);
    expect(guard.isSameOriginPost(headers({}), ORIGIN)).toBe(true);
  });
});
