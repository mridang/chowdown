/**
 * @packageDocumentation
 *
 * The vocabulary of the session module: the tables Better Auth reads and writes
 * for sign-in, by the names it looks them up under.
 */

import { account, jwks, session, user, verification } from './schema';

/** The sign-in tables Better Auth reads and writes, by the names it looks them up under. */
export const SIGN_IN_TABLES = { user, session, account, verification, jwks };
