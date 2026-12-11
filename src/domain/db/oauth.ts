/**
 * @packageDocumentation
 *
 * The apps a person has connected, read from Better Auth's OAuth tables: an
 * approval is an `oauth_consent` row, an assistant is an `oauth_client` row, and
 * their tokens are `oauth_access_token` and `oauth_refresh_token` rows. The
 * person a row belongs to is the sign-in user linked to the app's `users` row
 * (`user.app_user_id`), so every query goes through that link.
 */

import { and, desc, eq, lt, notInArray, sql } from 'drizzle-orm';

import {
  NEUTRAL_CLIENT_NAME,
  clientIdentity,
  logSecurityEvent,
  sanitiseDisplayName,
} from '@/domain/modules/oauth';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthConsent,
  oauthRefreshToken,
  user,
} from '@/domain/db/schema';
import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { RateLimiter } from '@/utils/limit';
import { systemClock } from '@/utils/clock';
import type { Sweeps } from '@/domain/modules/oauth';
import type { Database } from '@/domain/db/client';

const DAY = 24 * 60 * 60;

/** How long an expired token or assertion is kept before the sweep removes it. */
const EXPIRED_ROW_GRACE_SECONDS = DAY;

/** How long an approval may sit unused before it ends (its tokens with it). */
const IDLE_CONSENT_SECONDS = 180 * DAY;

/** How long a client nobody approved is kept before the sweep removes it. */
const UNUSED_CLIENT_KEEP_SECONDS = 30 * DAY;

/** How long a rate-limit counter must sit idle before the background sweep removes it (one day). */
const IDLE_COUNTER_SECONDS = DAY;

/** An approved application as the user sees it in the app. */
export interface ConnectedApp {
  /** The approval to pass to {@link revokeConnectedApp}. */
  readonly grantId: string;
  /** The app's name, cleaned for showing (it may have been saved before the current rules). */
  readonly name: string;
  /** The most the app may do: the union of the scopes of its approvals. */
  readonly scope: readonly string[];
  /** How many separate approvals of the app there are. */
  readonly installs: number;
  /** The domain that published the app, or null for an app that registered itself unverified. */
  readonly domain: string | null;
  /** The picture the app publishes for itself, or null when it has none. */
  readonly logoUri: string | null;
  readonly connectedAt: string;
  readonly lastUsedAt: string | null;
}

const collator = new Intl.Collator();

/**
 * The scopes a consent holds. Better Auth stores them as a JSON array of
 * strings; anything that is not one is read as no scopes.
 *
 * @param stored - the `scopes` column of a consent
 * @returns the scopes
 */
function scopesOf(stored: string): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === 'string')
      : [];
  } catch {
    return [];
  }
}

/**
 * The applications a user has approved and not revoked, newest first. An app is
 * listed once: each approval of an app is one connection in the list, and the
 * approvals of one app are shown together (the newest date, the widest access,
 * the latest use of any, and how many there are).
 *
 * @param db - the database
 * @param userId - the app's user id
 * @returns the connected apps
 */
export async function listConnectedApps(
  db: Database,
  userId: number,
): Promise<readonly ConnectedApp[]> {
  const rows = await db
    .select({
      consent: oauthConsent,
      name: oauthClient.name,
      icon: oauthClient.icon,
    })
    .from(oauthConsent)
    .innerJoin(user, eq(user.id, oauthConsent.userId))
    .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(eq(user.appUserId, userId))
    .orderBy(desc(oauthConsent.createdAt));
  if (rows.length === 0) {
    return [];
  }
  const issued = await db
    .select({
      clientId: oauthAccessToken.clientId,
      lastIssued: sql<number | null>`max(${oauthAccessToken.createdAt})`,
    })
    .from(oauthAccessToken)
    .innerJoin(user, eq(user.id, oauthAccessToken.userId))
    .where(eq(user.appUserId, userId))
    .groupBy(oauthAccessToken.clientId);
  const lastIssuedOf = new Map(
    issued.map((row) => [row.clientId, row.lastIssued] as const),
  );
  return [...Map.groupBy(rows, (r) => r.consent.clientId).values()].flatMap(
    ([newest, ...older]) => {
      if (!newest) {
        return [];
      }
      const all = [newest, ...older];
      const scopes = [
        ...new Set(all.flatMap((r) => scopesOf(r.consent.scopes))),
      ];
      const identity = clientIdentity({
        clientId: newest.consent.clientId,
        kind: newest.consent.clientId.startsWith('https://') ? 'cimd' : 'dcr',
      });
      const lastUsed = lastIssuedOf.get(newest.consent.clientId);
      return [
        {
          grantId: newest.consent.id,
          name: sanitiseDisplayName(
            newest.name ?? newest.consent.clientId,
            NEUTRAL_CLIENT_NAME,
          ),
          scope: scopes.toSorted((a, b) => collator.compare(a, b)),
          installs: all.length,
          domain: identity.kind === 'domain' ? identity.domain : null,
          logoUri: identity.kind === 'domain' ? (newest.icon ?? null) : null,
          connectedAt: (newest.consent.createdAt ?? new Date(0)).toISOString(),
          lastUsedAt:
            lastUsed === null || lastUsed === undefined
              ? null
              : new Date(lastUsed).toISOString(),
        },
      ];
    },
  );
}

/**
 * Whether `url` is the picture of an app the user has connected, which is what
 * entitles them to have the image proxy fetch it (see `images/access.ts`).
 *
 * @param db - the database
 * @param userId - the app's user id
 * @param url - the picture's address
 * @returns true when the person has connected an app published with that picture
 */
export async function userHasConnectedLogo(
  db: Database,
  userId: number,
  url: string,
): Promise<boolean> {
  const row = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .innerJoin(user, eq(user.id, oauthConsent.userId))
    .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
    .where(
      and(
        eq(user.appUserId, userId),
        sql`${oauthConsent.clientId} LIKE 'https://%'`,
        eq(oauthClient.icon, url),
      ),
    )
    .limit(1);
  return row.length > 0;
}

/**
 * Disconnect an app: end the approval named and every other approval the user
 * has given the same app, with the tokens issued to it, so every install of it
 * stops working. Returns false when the approval is not theirs.
 *
 * @param db - the database
 * @param userId - the app's user id
 * @param consentId - the approval to end (the `id` of the connected app)
 * @returns whether an approval was ended
 */
export async function revokeConnectedApp(
  db: Database,
  userId: number,
  consentId: string,
): Promise<boolean> {
  const [target] = await db
    .select({
      clientId: oauthConsent.clientId,
      userId: oauthConsent.userId,
    })
    .from(oauthConsent)
    .innerJoin(user, eq(user.id, oauthConsent.userId))
    .where(and(eq(oauthConsent.id, consentId), eq(user.appUserId, userId)))
    .limit(1);
  if (!target?.userId) {
    return false;
  }
  const sameApp = and(
    eq(oauthConsent.clientId, target.clientId),
    eq(oauthConsent.userId, target.userId),
  );
  const ended = await db
    .select({ id: oauthConsent.id })
    .from(oauthConsent)
    .where(sameApp);
  await db.batch([
    db
      .delete(oauthAccessToken)
      .where(
        and(
          eq(oauthAccessToken.clientId, target.clientId),
          eq(oauthAccessToken.userId, target.userId),
        ),
      ),
    db
      .delete(oauthRefreshToken)
      .where(
        and(
          eq(oauthRefreshToken.clientId, target.clientId),
          eq(oauthRefreshToken.userId, target.userId),
        ),
      ),
    db.delete(oauthConsent).where(sameApp),
  ]);
  logSecurityEvent('oauth.grant_revoked', {
    grantId: consentId,
    userId,
    grants: ended.length,
    reason: 'disconnected_by_user',
  });
  return true;
}

/**
 * Delete OAuth rows that are stale at `now` (Unix seconds): expired tokens and
 * client assertions, approvals nobody has used for a long time (their tokens
 * end with them), and clients nobody has approved. Safe to run at any time and
 * by several requests at once.
 *
 * @param db - the database
 * @param now - the time now, in Unix seconds
 */
export async function purgeOAuthData(
  db: Database,
  now: number = Math.floor(Date.now() / 1000),
): Promise<void> {
  const expiredBefore = new Date((now - EXPIRED_ROW_GRACE_SECONDS) * 1000);
  const idleBefore = new Date((now - IDLE_CONSENT_SECONDS) * 1000);
  const unusedBefore = new Date((now - UNUSED_CLIENT_KEEP_SECONDS) * 1000);
  const idleAt = idleBefore.getTime();
  const idleApproval = (
    table: typeof oauthAccessToken | typeof oauthRefreshToken,
  ) =>
    sql`(${table.clientId}, ${table.userId}) IN (SELECT ${oauthConsent.clientId}, ${oauthConsent.userId} FROM ${oauthConsent} WHERE ${oauthConsent.updatedAt} < ${idleAt})`;
  await db.batch([
    db.delete(oauthAccessToken).where(idleApproval(oauthAccessToken)),
    db.delete(oauthRefreshToken).where(idleApproval(oauthRefreshToken)),
    db
      .delete(oauthAccessToken)
      .where(lt(oauthAccessToken.expiresAt, expiredBefore)),
    db
      .delete(oauthRefreshToken)
      .where(lt(oauthRefreshToken.expiresAt, expiredBefore)),
    db
      .delete(oauthClientAssertion)
      .where(lt(oauthClientAssertion.expiresAt, expiredBefore)),
    db.delete(oauthConsent).where(lt(oauthConsent.updatedAt, idleBefore)),
    db
      .delete(oauthClient)
      .where(
        and(
          lt(oauthClient.createdAt, unusedBefore),
          notInArray(
            oauthClient.clientId,
            db.select({ clientId: oauthConsent.clientId }).from(oauthConsent),
          ),
          notInArray(
            oauthClient.clientId,
            db
              .select({ clientId: oauthRefreshToken.clientId })
              .from(oauthRefreshToken),
          ),
        ),
      ),
  ]);
}

/**
 * The clean-ups a request may start in the background (see `sweepSometimes`):
 * stale OAuth rows and idle rate-limit counters.
 *
 * @param db - the database
 * @returns the two sweeps
 */
export function oauthSweeps(db: Database): Sweeps {
  return {
    purgeOAuth: async () => purgeOAuthData(db),
    purgeRateLimits: async () =>
      new RateLimiter(new D1RateLimitStore(db.$client), systemClock).purge(
        IDLE_COUNTER_SECONDS,
      ),
  };
}
