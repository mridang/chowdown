import { describe, expect, it } from '@jest/globals';
import { NextResponse } from 'next/server';

import { AuthResponses } from '@/app/_auth/responses';
import { RETURN_COOKIE, STATE_COOKIE } from '@/domain/modules/identity';

const responses = new AuthResponses();

const start = (returnTo: string | undefined, secure = true) => {
  const response = NextResponse.next();
  responses.startCookies(response, {
    state: 'signin.abc',
    returnTo,
    secure,
  });
  return response;
};

describe('AuthResponses.refusal', () => {
  it('answers with a problem document that is never cached', async () => {
    const res = responses.refusal({
      status: 403,
      type: '/problems/forbidden',
      title: 'Forbidden',
      detail: 'Cross-site requests are not allowed.',
    });
    expect(res.status).toBe(403);
    expect(res.headers.get('content-type')).toBe('application/problem+json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      type: '/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      detail: 'Cross-site requests are not allowed.',
    });
  });
});

describe('AuthResponses.startCookies', () => {
  it('keeps the state in a short-lived, httpOnly, lax cookie', () => {
    expect(start('/app').cookies.get(STATE_COOKIE)).toMatchObject({
      value: 'signin.abc',
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
      secure: true,
    });
  });

  it('remembers where to land afterwards with the same attributes', () => {
    expect(start('/recipes/add').cookies.get(RETURN_COOKIE)).toMatchObject({
      value: '/recipes/add',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 600,
    });
  });

  it('clears an earlier return path when there is none this time', () => {
    const cookie = start(undefined).cookies.get(RETURN_COOKIE);
    expect(cookie).toMatchObject({ value: '', expires: new Date(0) });
  });

  it('is not Secure over plain http (local development)', () => {
    expect(start('/app', false).cookies.get(STATE_COOKIE)?.secure).toBe(false);
  });
});

describe('AuthResponses.finish', () => {
  it('redirects to the path on this site', () => {
    const response = responses.finish('https://app.test', '/app');
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://app.test/app');
  });

  it('clears both one-time cookies', () => {
    const response = responses.finish('https://app.test', '/app');
    expect(response.cookies.get(STATE_COOKIE)).toMatchObject({
      value: '',
      expires: new Date(0),
    });
    expect(response.cookies.get(RETURN_COOKIE)).toMatchObject({
      value: '',
      expires: new Date(0),
    });
  });
});
