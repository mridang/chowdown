/**
 * @packageDocumentation
 *
 * The web responses of sign-in. The identity module decides what a refusal says
 * and what a Google round trip must remember, and hands that back as plain
 * data. This file is where that data becomes a `NextResponse`, because
 * building responses and setting cookies is the job of a route, not of the
 * domain.
 */

import { NextResponse } from 'next/server';

import {
  RETURN_COOKIE,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
} from '@/domain/modules/identity';
import type { FlowStart, Refusal } from '@/domain/modules/identity';

/**
 * Turns the answers of the identity module into responses and cookies. It
 * keeps no state, so a route can build one wherever it needs it.
 */
export class AuthResponses {
  /**
   * The RFC 9457 problem response for a refusal. It is never cached, so a
   * refusal cannot be replayed to someone else.
   *
   * @param refusal - what the identity module decided
   */
  refusal({ status, type, title, detail }: Refusal): NextResponse {
    return NextResponse.json(
      { type, title, status, detail },
      {
        status,
        headers: {
          'Content-Type': 'application/problem+json',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  /**
   * Remember a round trip on `response`: the `state` for the callback to
   * check, and where to land after. Without a `returnTo`, an older one is
   * cleared, so an abandoned earlier attempt cannot send them somewhere stale.
   *
   * @param response - the redirect to Google
   * @param start - what the trip needs remembered
   */
  startCookies(
    response: NextResponse,
    { state, returnTo, secure }: FlowStart,
  ): void {
    const options = {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: STATE_TTL_SECONDS,
    } as const;
    response.cookies.set(STATE_COOKIE, state, options);
    if (returnTo) {
      response.cookies.set(RETURN_COOKIE, returnTo, options);
    } else {
      response.cookies.delete(RETURN_COOKIE);
    }
  }

  /**
   * Send the browser on to `path` on this site, with both one-time cookies
   * cleared.
   *
   * @param origin - the site's origin
   * @param path - where to land
   */
  finish(origin: string, path: string): NextResponse {
    const response = NextResponse.redirect(`${origin}${path}`);
    response.cookies.delete(RETURN_COOKIE);
    response.cookies.delete(STATE_COOKIE);
    return response;
  }
}
