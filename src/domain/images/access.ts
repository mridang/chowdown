/**
 * @packageDocumentation
 *
 * Which pictures a person may ask the proxy for. The proxy fetches pictures
 * from other websites, so left open to any address it would be a free image
 * relay for the whole web. Here only signed-in people may use it, and only for
 * the photos their own recipes list in `>> images:` and the logos of the apps
 * they have connected, which is exactly the set the pages ever ask for. (The edge keeps a copy of each photo, so the check
 * runs only when it has none.)
 */

import { problems } from '@/domain/http/api';
import { getDatabase } from '@/domain/db/client';
import { services } from '@/domain/services';
import { userHasCover } from '@/domain/images/cover-ownership';

/** Resolves the signed-in user's id, or null. Injected so tests need no cookie. */
type SessionUid = () => Promise<number | null>;

/**
 * Refuses a caller who is not signed in. The request carries no identity of its
 * own here (the session is a cookie), so it is ignored; `sessionUid` reads it.
 */
export async function authenticate(
  _request?: Request,
  sessionUid: SessionUid = async () => services().identity.getSessionUid(),
): Promise<Response | undefined> {
  return (await sessionUid()) === null ? problems.unauthorized() : undefined;
}

/** This app does not sign its picture addresses: who may ask is decided by `mayFetch`. */
export function signatureFor(): string | undefined {
  return undefined;
}

/**
 * This app does not sign its picture addresses, so there is nothing to check.
 * Async to match the shared `ImageAccess` interface the service awaits; who may
 * ask is decided by {@link authenticate} and {@link mayFetch}, not a signature.
 */
export async function signatureValid(): Promise<boolean> {
  return true;
}

/**
 * Whether `url` is a photo one of the signed-in person's recipes lists, or the
 * logo of an app they have connected.
 */
export async function mayFetch(
  url: string,
  sessionUid: SessionUid = async () => services().identity.getSessionUid(),
): Promise<boolean> {
  const uid = await sessionUid();
  if (uid === null) {
    return false;
  }
  const db = getDatabase();
  return (
    (await userHasCover(db, uid, url)) ||
    (await services().identity.connections.userHasConnectedLogo(uid, url))
  );
}
