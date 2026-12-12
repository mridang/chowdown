/**
 * @packageDocumentation
 *
 * The rules of sign-in. {@link IdentityService} answers who a request is from
 * and guards the routes that need a signed-in caller. {@link RequestGuard}
 * refuses requests made from another site, {@link SignInFlow} holds the
 * one-time `state`, the return path and the cookies of a Google round trip, and
 * {@link AppAuthFactory} builds this app's Better Auth instance. None of them
 * keep state between calls, so the helpers can be built wherever they are used.
 */

import { NextResponse } from 'next/server';

import { OAuth } from '@/lib/oauth';
import { appOrigins } from '@/lib/cloudflare';
import { isPublicWebUrl } from '@/utils/url';
import { errorContext } from '@/utils/tracing';
import { MCP_URL, SITE_NAME, SITE_URL } from '@/domain/pure/site';
import {
  AUTH_BASE_PATH,
  GOOGLE_CALLBACK_PATH,
  MAX_METADATA_BYTES,
  METADATA_TIMEOUT_MS,
  OAUTH_SCOPES,
  RETURN_COOKIE,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
  USER_FIELDS,
} from './model';
import {
  account,
  jwks,
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
  session,
  user,
  verification,
} from './schema';
import type {
  AppAuth,
  AppAuthOptions,
  Caller,
  FlowStart,
  MetadataFetch,
  SessionPayload,
  SignedIn,
  StateCheck,
  User,
} from './model';
import type { ConnectionRepository, UserRepository } from './repository';
import type { RequestPlatform } from './ports';

/** The tables Better Auth reads and writes, by the names it looks them up under. */
const authTables = {
  user,
  session,
  account,
  verification,
  jwks,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};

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
      return { ok: false, response: refused };
    }
    const person = await this.getCurrentUser();
    return person
      ? { ok: true, user: person }
      : {
          ok: false,
          response: this.guard.refusal(
            401,
            '/problems/unauthorized',
            'Unauthorized',
            'Sign in first.',
          ),
        };
  }
}

/**
 * Cross-site request forgery checks and the refusals they send. The session
 * cookie is `SameSite=Lax`, which already keeps it off cross-site POSTs; this
 * is a second layer that refuses a request made from another site. Refusals
 * are RFC 9457 problem documents.
 */
export class RequestGuard {
  /**
   * Whether a form post came from our own pages. Browsers say where a request
   * came from in `Sec-Fetch-Site` (reliable, and not affected by referrer
   * policy) and `Origin`. A page served with `Referrer-Policy: no-referrer`,
   * as the approval screen is, sends `Origin: null` on its own same-site form
   * posts, so `null` is not treated as hostile when `Sec-Fetch-Site` says the
   * request is same-origin.
   *
   * @param headers - the request's headers
   * @param origin - the site's own origin
   */
  isSameOriginPost(headers: Headers, origin: string): boolean {
    const fetchSite = headers.get('sec-fetch-site');
    if (fetchSite) {
      return fetchSite === 'same-origin';
    }
    const sentFrom = headers.get('origin');
    return !sentFrom || sentFrom === origin;
  }

  /**
   * A problem response with the fixed shape every refusal here has.
   *
   * @param status - 401 or 403
   * @param type - the problem type
   * @param title - the short title
   * @param detail - the explanation for the caller
   */
  refusal(
    status: 401 | 403,
    type: string,
    title: string,
    detail: string,
  ): NextResponse {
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
   * The refusal for a request made from another site, or undefined when it
   * came from our own pages. Signing someone out from another site is a
   * nuisance attack, so it is checked before anything about who is signed in
   * is revealed.
   *
   * @param request - the request being served
   */
  crossSiteRefusal(request: Request): NextResponse | undefined {
    return this.isSameOriginPost(request.headers, appOrigins.of(request))
      ? undefined
      : this.refusal(
          403,
          '/problems/forbidden',
          'Forbidden',
          'Cross-site requests are not allowed.',
        );
  }
}

/**
 * A Google round trip from this app's side: the one-time `state` value, the
 * return path and the two short-lived cookies that carry them. The `state` is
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

/**
 * Builds this app's sign-in and OAuth server: the values the shared OAuth
 * library is configured with. People sign in with Google; assistants connect
 * through the OAuth server, whose scopes and protected resource are chowdown's.
 * The app's own `users` row is claimed on a person's first sign-in and linked
 * from the sign-in user by `appUserId`, never derived from the Better Auth user
 * id (those ids are text).
 */
export class AppAuthFactory {
  /**
   * @param users - where a person's `users` row is claimed on first sign-in
   * @param flow - the round trip's addresses
   */
  constructor(
    private readonly users: UserRepository,
    private readonly flow: SignInFlow = new SignInFlow(),
  ) {}

  /**
   * How the OAuth server reads a connecting app's metadata document. The
   * shared library's transport is Node-only, so this one uses `fetch`: the
   * address must be an HTTPS address of a named public host (never an IP
   * literal), redirects are never followed, the wait is bounded, and the answer
   * is cut off at a small size.
   *
   * @param fetcher - the `fetch` to ask with
   * @returns the function the OAuth server calls for a document
   */
  metadataFetch(fetcher: typeof fetch = fetch): MetadataFetch {
    return async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.protocol !== 'https:' || !isPublicWebUrl(url.href)) {
        return new Response(null, { status: 400 });
      }
      const response = await fetcher(url, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(METADATA_TIMEOUT_MS),
      });
      const body = await response.arrayBuffer();
      return body.byteLength > MAX_METADATA_BYTES
        ? new Response(null, { status: 502 })
        : new Response(body, {
            status: response.status,
            headers: response.headers,
          });
    };
  }

  /**
   * The Better Auth instance of this app.
   *
   * @param options - what sign-in is set up with
   * @returns the instance
   */
  create(options: Readonly<AppAuthOptions>): AppAuth {
    const baseUrl = options.baseUrl ?? SITE_URL;
    return new OAuth({
      name: SITE_NAME,
      baseUrl,
      secret: options.secret,
      database: options.database,
      schema: authTables,
      providers: {
        google: {
          ...options.google,
          redirectURI: this.flow.googleRedirectUri(baseUrl),
        },
      },
      trustedProviders: ['google'],
      basePath: AUTH_BASE_PATH,
      scopes: OAUTH_SCOPES,
      resource: MCP_URL,
      pages: { login: '/', consent: '/oauth/consent' },
      dynamicClientRegistration: true,
      clientMetadata: {
        fetchResource: this.metadataFetch(options.fetcher),
        profile: 'mcp-2026-07-28',
      },
      userFields: USER_FIELDS,
      onSignUp: async (created) => {
        const row = await this.users.claim({
          email: created.email,
          name: created.name,
          picture: created.image ?? undefined,
        });
        return { appUserId: row.id };
      },
    }).instance;
  }
}
