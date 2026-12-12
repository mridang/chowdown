/**
 * @packageDocumentation
 *
 * The rules of sign-in. {@link IdentityService} answers who a request is from
 * and guards the routes that need a signed-in caller. The stateless helpers it
 * carries, the cross-site guard and the Google round trip, live in
 * `@/domain/pure/signin`.
 */

import { errorContext } from '@/utils/tracing';
import { RequestGuard, SignInFlow } from '@/domain/pure/signin';
import { AUTH_BASE_PATH } from './model';
import type { AppAuth, Caller, SessionPayload, SignedIn, User } from './model';
import type { UserRepository } from './repository';
import type { RequestPlatform } from './ports';

/**
 * Who a request is from. Reads the sign-in session of the request being served
 * and answers with the person's `users` row. The session itself is Better
 * Auth's; a cookie is only believed while the person's row still exists.
 */
export class IdentityService {
  /** Refuses requests made from another site. */
  readonly guard = new RequestGuard();

  /** Handles the one-time state, return path and cookies of a Google round trip. */
  readonly flow = new SignInFlow();

  /**
   * @param users - the `users` table
   * @param platform - the request being served
   */
  constructor(
    readonly users: UserRepository,
    private readonly platform: RequestPlatform,
  ) {}

  /** The sign-in server, for the routes that hand a request to it. */
  auth(): AppAuth {
    return this.platform.auth();
  }

  /**
   * Hand a request to the sign-in server under another path on the same
   * origin, with the same method, headers and body. Assistants and provider
   * consoles still hold the paths this app served before Better Auth owned the
   * OAuth server, so each of those paths forwards here and Better Auth answers.
   *
   * @param request - the request as it arrived
   * @param path - the path to send it to, relative to `/api/auth`
   * @returns the sign-in server's answer
   */
  async forwardToAuth(request: Request, path: string): Promise<Response> {
    const url = new URL(request.url);
    const target = new URL(`${AUTH_BASE_PATH}${path}${url.search}`, url.origin);
    return this.platform.auth().handler(new Request(target, request));
  }

  /**
   * The person a request was made by, or null when nobody is signed in. Only
   * the internal user number goes into the error context, so a failure in the
   * request shows who it was for without carrying anything personal.
   *
   * @param requestHeaders - the headers of the request
   */
  async signedInFrom(requestHeaders: Headers): Promise<SignedIn | null> {
    if (!this.platform.sessionConfigured()) {
      return null;
    }
    const answer = await this.platform.auth().api.getSession({
      headers: requestHeaders,
      query: { disableCookieCache: true },
    });
    if (!answer) {
      return null;
    }
    const linked = answer.user.appUserId;
    if (typeof linked !== 'number') {
      return null;
    }
    const person = await this.users.findById(linked);
    if (!person) {
      return null;
    }
    await errorContext.set({ 'user.id': person.id, 'auth.method': 'session' });
    return {
      session: {
        uid: person.id,
        email: person.email,
        ...(person.name ? { name: person.name } : {}),
        ...(person.picture ? { picture: person.picture } : {}),
        ep: person.session_epoch,
        exp: Math.floor(answer.session.expiresAt.getTime() / 1000),
      },
      user: person,
    };
  }

  /** The signed-in person of the request being served, or null. */
  async getCurrentUser(): Promise<User | null> {
    const signedIn = await this.signedInFrom(await this.platform.headers());
    return signedIn?.user ?? null;
  }

  /** The session of the request being served, or null. */
  async getSession(): Promise<SessionPayload | null> {
    const signedIn = await this.signedInFrom(await this.platform.headers());
    return signedIn?.session ?? null;
  }

  /** The id of the signed-in person, or null. */
  async getSessionUid(): Promise<number | null> {
    const current = await this.getSession();
    return current?.uid ?? null;
  }

  /** Same as {@link getSessionUid}: a session is always read live. */
  async getLiveSessionUid(): Promise<number | null> {
    return this.getSessionUid();
  }

  /**
   * Gate a route on a same-origin request from a signed-in person.
   *
   * @param request - the request being served
   * @returns the person, or the 403 or 401 to send back
   */
  async requireSignedIn(request: Request): Promise<Caller> {
    const refused = this.guard.crossSiteRefusal(request);
    if (refused) {
      return { ok: false, refusal: refused };
    }
    const person = await this.getCurrentUser();
    return person
      ? { ok: true, user: person }
      : {
          ok: false,
          refusal: {
            status: 401,
            type: '/problems/unauthorized',
            title: 'Unauthorized',
            detail: 'Sign in first.',
          },
        };
  }
}
