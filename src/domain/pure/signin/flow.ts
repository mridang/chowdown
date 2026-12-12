/**
 * @packageDocumentation
 *
 * The addresses, state values and cookies of a Google sign-in round trip. The
 * class keeps nothing between calls, so routes build one where they need it.
 */

import { SITE_URL } from '@/domain/pure/site';
import { GOOGLE_CALLBACK_PATH } from './model';
import type { StateCheck } from './model';

/**
 * A Google round trip from this app's side: the one-time `state` value and the
 * return path. The `state` is
 * the CSRF check (the callback only proceeds when the value Google hands back
 * matches the one kept in a cookie) and says which ask the trip was for, so all
 * asks can share one registered callback address.
 */
export class SignInFlow {
  /**
   * The path if it is a safe same-site path (starts with a single `/`, no
   * backslashes or control characters), otherwise undefined. The value comes
   * from a query string, so anything else would make the login page an open
   * redirect.
   *
   * @param value - the requested return path
   */
  safeReturnPath(value: string | null | undefined): string | undefined {
    if (!value || !value.startsWith('/') || value.startsWith('//')) {
      return undefined;
    }
    return Array.from(value).some(
      (char) => char === '\\' || (char.codePointAt(0) ?? 0) < 0x20,
    )
      ? undefined
      : value;
  }

  /**
   * A fresh `state` for the given purpose: `<purpose>.<random>`.
   *
   * @param purpose - the ask the round trip is for
   */
  freshState(purpose: string): string {
    return `${purpose}.${crypto.randomUUID()}`;
  }

  /**
   * What a `state` value was made for, or undefined when it is not one of
   * `validPurposes`. This only reads the label; trusting it still requires the
   * value to match the cookie.
   *
   * @param state - the value Google handed back
   * @param validPurposes - the labels that count as ours
   */
  purposeOf(
    state: string,
    validPurposes: readonly string[],
  ): string | undefined {
    const [purpose, nonce] = state.split('.');
    return purpose && nonce && validPurposes.includes(purpose)
      ? purpose
      : undefined;
  }

  /**
   * Check the `state` Google handed back against the one kept in the cookie.
   * They must both be present and equal, and the value must carry one of our
   * labels.
   *
   * @param state - the value Google handed back
   * @param expected - the value kept in the cookie
   * @param validPurposes - the labels that count as ours
   */
  checkState(
    state: string | null,
    expected: string | undefined,
    validPurposes: readonly string[],
  ): StateCheck {
    const purpose = state ? this.purposeOf(state, validPurposes) : undefined;
    if (state && expected && state === expected && purpose) {
      return { ok: true, purpose };
    }
    return { ok: false, claimed: purpose };
  }

  /**
   * The Google callback address registered with Google: this site's origin and
   * the callback path. Sign-in and the Drive consent flow send the same
   * address, so both round trips come back to one route.
   *
   * @param baseUrl - the site's public origin
   */
  googleRedirectUri(baseUrl: string = SITE_URL): string {
    return `${baseUrl}${GOOGLE_CALLBACK_PATH}`;
  }

  /**
   * Only the Set-Cookie headers of a Better Auth answer, as a new `Headers`.
   * Each cookie stays its own header, so none is lost when the answer is
   * passed on.
   *
   * @param answered - the headers Better Auth answered with
   */
  cookieHeaders(answered: Headers): Headers {
    return new Headers(
      answered
        .getSetCookie()
        .map((cookie): [string, string] => ['set-cookie', cookie]),
    );
  }
}
