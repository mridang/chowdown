/**
 * @packageDocumentation
 *
 * Ending a person's Better Auth sessions. A session is a row Better Auth keeps,
 * so "sign out everywhere" deletes the rows of the person's sign-in user, on
 * every device at once.
 */

import { eq, inArray } from 'drizzle-orm';

import { getDatabase } from '@/domain/db/client';
import { session, user } from '@/domain/db/schema';

/**
 * Delete every Better Auth session of the app user with this id, by following
 * the link from the sign-in user to the users row.
 *
 * @param appUserId - the id of the app's own user
 */
export async function endAllSessions(appUserId: number): Promise<void> {
  const db = getDatabase();
  const linked = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.appUserId, appUserId));
  if (linked.length > 0) {
    await db.delete(session).where(
      inArray(
        session.userId,
        linked.map((row) => row.id),
      ),
    );
  }
}
