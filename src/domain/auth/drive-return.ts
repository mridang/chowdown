/**
 * @packageDocumentation
 *
 * The return of a Google round trip that connects Drive. Google sends every
 * round trip back to {@link GOOGLE_CALLBACK_PATH}; the callback tells a Drive
 * return apart from a sign-in by the one-time `state` it was started with, and
 * a Drive return is finished here. Failures send people back with a fixed flag
 * rather than leaking details.
 */

import { GoogleOAuthClient } from '@/domain/google/auth';
import { checkState } from '@/domain/web-security';
import { errorContext } from '@/utils/tracing';
import { runtime, appOrigins } from '@/lib/cloudflare';
import { logError, logWarn } from '@/utils/log';
import {
  EXTRA_PURPOSES,
  GOOGLE_CALLBACK_PATH,
  RETURN_COOKIE,
  STATE_COOKIE,
} from '@/domain/auth/app';
import { OTHER_FLOWS } from '@/domain/auth/hooks';
import { finishFlow } from '@/domain/session/auth/flow-cookies';
import { safeReturnPath } from '@/domain/web-security';
import type { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/** The purpose label a Drive round trip carries at the front of its `state`. */
const DRIVE_PURPOSE = 'drive';

/**
 * Whether a callback is the return of a Drive round trip: its `state` was made
 * for Drive and matches the one-time cookie the round trip left behind.
 *
 * @param request - the callback request
 * @returns true for a Drive return
 */
export function isDriveReturn(request: NextRequest): boolean {
  const state = request.nextUrl.searchParams.get('state');
  const expected = request.cookies.get(STATE_COOKIE)?.value;
  const checked = checkState(state, expected, EXTRA_PURPOSES);
  return checked.ok && checked.purpose === DRIVE_PURPOSE;
}

/**
 * Finish a Drive round trip: check the state, exchange the code and load the
 * Google account, then connect Drive for the signed-in person.
 *
 * @param request - the callback request
 * @returns the redirect that ends the round trip
 */
export async function finishDriveReturn(
  request: NextRequest,
): Promise<NextResponse> {
  const env = runtime.env();
  const origin = appOrigins.of(request);
  const url = request.nextUrl;
  const code = url.searchParams.get('code');
  const oauthError = url.searchParams.get('error');
  const failure = OTHER_FLOWS[DRIVE_PURPOSE].failurePath;
  await errorContext.set({
    'auth.provider': 'google',
    'auth.flow': DRIVE_PURPOSE,
    'auth.step': 'consent',
  });
  if (!code) {
    await errorContext.set({
      'auth.failure': oauthError ? 'denied' : 'no_code',
    });
    logWarn({
      event: 'auth.callback.no_code',
      purpose: DRIVE_PURPOSE,
      oauthError,
    });
    return finishFlow(origin, failure(oauthError ? 'denied' : 'error'));
  }
  if (!env.GOOGLE_OAUTH_CLIENT_ID || !env.GOOGLE_OAUTH_CLIENT_SECRET) {
    await errorContext.set({ 'auth.failure': 'not_configured' });
    logError({
      event: 'auth.callback.not_configured',
      missing: ['GOOGLE_OAUTH_CLIENT_ID'],
    });
    return finishFlow(origin, failure('error'));
  }
  const context = {
    request,
    env,
    origin,
    returnTo: safeReturnPath(request.cookies.get(RETURN_COOKIE)?.value),
  };
  const client = new GoogleOAuthClient({
    clientId: env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
  });
  try {
    await errorContext.set({ 'auth.step': 'exchange' });
    const tokens = await client.exchangeCode({
      code,
      redirectUri: `${origin}${GOOGLE_CALLBACK_PATH}`,
    });
    if (!tokens.ok) {
      await errorContext.set({ 'auth.failure': 'token_exchange_failed' });
      logError({
        event: 'auth.callback.failed',
        error: `token exchange: http ${tokens.status}`,
      });
      return finishFlow(origin, failure('error'));
    }
    await errorContext.set({ 'auth.step': 'userinfo' });
    const info = await client.getUserInfo(tokens.value.access_token);
    if (!info.ok) {
      await errorContext.set({ 'auth.failure': 'userinfo_failed' });
      logError({
        event: 'auth.callback.failed',
        error: `userinfo: http ${info.status}`,
      });
      return finishFlow(origin, failure('error'));
    }
    await errorContext.set({ 'auth.step': 'finish' });
    const done = await OTHER_FLOWS[DRIVE_PURPOSE].complete(
      context,
      info.value,
      tokens.value,
    );
    await errorContext.set({ 'auth.step': 'done' });
    return done;
  } catch (error) {
    await errorContext.set({ 'auth.failure': 'finish_failed' });
    logError({
      event: 'auth.callback.failed',
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : String(error),
    });
    return finishFlow(origin, failure('error'));
  }
}
