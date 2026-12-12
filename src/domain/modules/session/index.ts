/**
 * @packageDocumentation
 *
 * The Better Auth side of sign-in: the sign-in `user`, `session`, `account`,
 * `verification` and `jwks` tables, ending a person's sessions and finding the
 * sign-in ids that belong to an app user. {@link SessionService} is the entry
 * point.
 *
 * @example
 * ```ts
 * import { SessionService } from '@/domain/modules/session';
 *
 * const session: SessionService = services().session;
 * await session.endAll(caller.user.id);
 * ```
 */

export { SessionRepository } from './repository';
export { SessionService } from './service';
export { SIGN_IN_TABLES } from './model';
