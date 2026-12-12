/**
 * @packageDocumentation
 *
 * Who a request is from. Reads the sign-in session of the request being served
 * and answers with the person's `users` row, and guards the routes that need a
 * signed-in caller.
 */

import { errorContext } from '@/utils/tracing';
import { crossSiteRefusal, refusal } from './guard';
import { forwardTo } from './legacy-paths';
import type { AppAuth } from './better-auth';
import type { Caller } from './guard';
import type { ConnectionRepository } from './connections';
import type { RequestPlatform } from './ports';
import type { SessionPayload } from './session';
import type { UserRepository } from './repository';
import type { User } from './users';

/** A person who is signed in: the session claims and the person's row. */
export interface SignedIn {
  readonly session: SessionPayload;
  readonly user: User;
}

/** Answers who the caller is. */
export class IdentityService {
  /**
   * @param users - the `users` table
   * @param connections - the apps a person has connected
   * @param platform - the request being served
   */
  constructor(
    readonly users: UserRepository,
    readonly connections: ConnectionRepository,
    private readonly platform: RequestPlatform,
  ) {}

  /** The sign-in server, for the routes that hand a request to it. */
  auth(): AppAuth {
    return this.platform.auth();
  }

  /**
   * Hand a request to the sign-in server at the path it serves it on.
   * @param request - the request to forward
   * @param path - the path under the sign-in server's base path
   */
  async forwardToAuth(request: Request, path: string): Promise<Response> {
    return forwardTo(
      async (forwarded) => this.platform.auth().handler(forwarded),
      request,
      path,
    );
  }

  /**
   * The person a request was made by, or null when nobody is signed in.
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
    const user = await this.users.findById(linked);
    if (!user) {
      return null;
    }
    // Only the internal number: an error in this request shows who it was for.
    await errorContext.set({ 'user.id': user.id, 'auth.method': 'session' });
    return {
      session: {
        uid: user.id,
        email: user.email,
        ...(user.name ? { name: user.name } : {}),
        ...(user.picture ? { picture: user.picture } : {}),
        ep: user.session_epoch,
        exp: Math.floor(answer.session.expiresAt.getTime() / 1000),
      },
      user,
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
    const session = await this.getSession();
    return session?.uid ?? null;
  }

  /** Same as {@link getSessionUid}: a session is always read live. */
  async getLiveSessionUid(): Promise<number | null> {
    return this.getSessionUid();
  }

  /**
   * Gate a route on a same-origin request from a signed-in person.
   * @param request - the request being served
   */
  async requireSignedIn(request: Request): Promise<Caller> {
    const refused = crossSiteRefusal(request);
    if (refused) {
      return { ok: false, response: refused };
    }
    const user = await this.getCurrentUser();
    return user
      ? { ok: true, user }
      : {
          ok: false,
          response: refusal(
            401,
            '/problems/unauthorized',
            'Unauthorized',
            'Sign in first.',
          ),
        };
  }
}
