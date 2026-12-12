/**
 * @packageDocumentation
 *
 * What the sign-in code needs to know about this app: the names of its cookies,
 * where people land, the path Google sends people back to, and the extra asks
 * a Google round trip can be for. Sign-in and sessions are Better Auth's (see
 * `better-auth.ts`); what is left here is the connect-Drive round trip and the
 * paths around it.
 */

/**
 * The cookie the old, self-signed session used. Better Auth never sets it, so
 * it is only cleared: a browser still holding one is signed out cleanly.
 */
export const SESSION_COOKIE = 'chowdown_session';

/** Name of the short-lived cookie holding the OAuth `state` value of a Drive round trip. */
export const STATE_COOKIE = 'chowdown_oauth_state';

/** Short-lived cookie holding the path to return to after a Drive round trip. */
export const RETURN_COOKIE = 'chowdown_return_to';

/** Where someone lands after signing in, unless they came from somewhere specific. */
export const LANDING_PATH = '/app';

/** Where someone lands when signing in failed, with a fixed flag rather than any detail. */
export const SIGN_IN_FAILED_PATH = '/?error=auth';

/**
 * The path Google sends the browser back to, for signing in and for connecting
 * Drive alike. It is the one path registered with Google, so both asks share it
 * and the callback tells them apart by the state it is given back.
 */
export const GOOGLE_CALLBACK_PATH = '/auth/callback';

/**
 * The asks a Google round trip can be for besides signing in (the label at the
 * front of the `state` value). Connecting Drive is the one this app has.
 */
export const EXTRA_PURPOSES: readonly string[] = ['drive'];

/**
 * Where a page sends a person whose session has been ended (they signed out
 * everywhere, or the account was deleted). The route clears the dead cookie
 * before going home; sending them straight home would find the cookie still
 * there, take it for a signed-in visit, and come back.
 */
export const ENDED_SESSION_PATH = '/auth/refresh';

/**
 * The scopes the sign-in server hands out: `openid`, plus the two scopes an
 * assistant can hold on a person's recipes. The names are the oauth module's
 * (`SCOPE_READ` and `SCOPE_WRITE`); a test keeps the two copies equal.
 */
export const OAUTH_SCOPES: readonly string[] = [
  'openid',
  'recipes:read',
  'recipes:write',
];
