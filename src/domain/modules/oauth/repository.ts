/**
 * @packageDocumentation
 *
 * What the OAuth module reads and writes: the Better Auth tables that say
 * which assistants a person has approved (clients, consents and tokens). The
 * repository takes the database in its constructor; it never reads the sign-in
 * tables, because the person's sign-in id comes from the {@link ConnectionOwners}
 * port.
 */

import { and, desc, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';

import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { RateLimiter } from '@/utils/limit';
import { systemClock } from '@/utils/clock';
import {
  EXPIRED_ROW_GRACE_SECONDS,
  IDLE_CONSENT_SECONDS,
  IDLE_COUNTER_SECONDS,
  NEUTRAL_CLIENT_NAME,
  UNUSED_CLIENT_KEEP_SECONDS,
} from './model';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthConsent,
  oauthRefreshToken,
} from './schema';
import { ClientDescriber, SecurityLog } from './service';
import type { ConnectedApp, Sweeps } from './model';
import type { ConnectionOwners } from './ports';
import type { Database } from '@/lib/cloudflare';

const collator = new Intl.Collator();

/**
 * The scopes a consent holds. Better Auth stores them as a JSON array of
 * strings; anything that is not one is read as no scopes.
 *
 * @param stored - the `scopes` column of a consent
 */
const scopesOf = (stored: string): readonly string[] => {
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === 'string')
      : [];
  } catch {
    return [];
  }
};

/**
 * The apps a person has connected, read from Better Auth's OAuth tables: an
 * approval is an `oauth_consent` row, an assistant is an `oauth_client` row, and
 * their tokens are `oauth_access_token` and `oauth_refresh_token` rows. The
 * person a row belongs to is the sign-in user linked to the app's `users` row,
 * which the {@link ConnectionOwners} port finds, so every query starts from
 * that link.
 */
export class ConnectionRepository {
  /**
   * @param db - the database
   * @param owners - finds the sign-in user of an app user
   * @param describer - names a connected app for showing
   * @param log - where the end of a connection is recorded
   */
  constructor(
    private readonly db: Database,
    private readonly owners: ConnectionOwners,
    private readonly describer: ClientDescriber = new ClientDescriber(),
    private readonly log: SecurityLog = new SecurityLog(),
  ) {}

  /**
   * The applications a user has approved and not revoked, newest first. An app
   * is listed once: the approvals of one app are shown together (the newest
   * date, the widest access, the latest use of any, and how many there are).
   *
   * @param userId - the app's user id
   * @returns the connected apps
   */
  async listConnectedApps(userId: number): Promise<readonly ConnectedApp[]> {
    const owners = await this.owners.authUserIdsOf(userId);
    if (owners.length === 0) {
      return [];
    }
    const rows = await this.db
      .select({
        consent: oauthConsent,
        name: oauthClient.name,
        icon: oauthClient.icon,
      })
      .from(oauthConsent)
      .leftJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(inArray(oauthConsent.userId, owners))
      .orderBy(desc(oauthConsent.createdAt));
    if (rows.length === 0) {
      return [];
    }
    const issued = await this.db
      .select({
        clientId: oauthAccessToken.clientId,
        lastIssued: sql<number | null>`max(${oauthAccessToken.createdAt})`,
      })
      .from(oauthAccessToken)
      .where(inArray(oauthAccessToken.userId, owners))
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
        const domain = this.domainOf(newest.consent.clientId);
        const lastUsed = lastIssuedOf.get(newest.consent.clientId);
        return [
          {
            grantId: newest.consent.id,
            name: this.describer.sanitiseName(
              newest.name ?? newest.consent.clientId,
              NEUTRAL_CLIENT_NAME,
            ),
            scope: scopes.toSorted((a, b) => collator.compare(a, b)),
            installs: all.length,
            domain,
            logoUri: domain === null ? null : (newest.icon ?? null),
            connectedAt: (
              newest.consent.createdAt ?? new Date(0)
            ).toISOString(),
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
   * The domain that published an app, or null for one that registered itself
   * unverified.
   *
   * @param clientId - the app's client id
   */
  domainOf(clientId: string): string | null {
    const identity = this.describer.identify({
      clientId,
      kind: clientId.startsWith('https://') ? 'cimd' : 'dcr',
    });
    return identity.kind === 'domain' ? identity.domain : null;
  }

  /**
   * Whether `url` is the picture of an app the user has connected, which is
   * what entitles them to have the image proxy fetch it.
   *
   * @param userId - the app's user id
   * @param url - the picture's address
   * @returns true when the person has connected an app published with that picture
   */
  async userHasConnectedLogo(userId: number, url: string): Promise<boolean> {
    const owners = await this.owners.authUserIdsOf(userId);
    if (owners.length === 0) {
      return false;
    }
    const row = await this.db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .innerJoin(oauthClient, eq(oauthClient.clientId, oauthConsent.clientId))
      .where(
        and(
          inArray(oauthConsent.userId, owners),
          sql`${oauthConsent.clientId} LIKE 'https://%'`,
          eq(oauthClient.icon, url),
        ),
      )
      .limit(1);
    return row.length > 0;
  }

  /**
   * Disconnect an app: end the approval named and every other approval the
   * user has given the same app, with the tokens issued to it, so every install
   * of it stops working.
   *
   * @param userId - the app's user id
   * @param consentId - the approval to end (the `grantId` of the connected app)
   * @returns whether an approval was ended; false when it is not theirs
   */
  async revokeConnectedApp(
    userId: number,
    consentId: string,
  ): Promise<boolean> {
    const owners = await this.owners.authUserIdsOf(userId);
    if (owners.length === 0) {
      return false;
    }
    const [target] = await this.db
      .select({
        clientId: oauthConsent.clientId,
        userId: oauthConsent.userId,
      })
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.id, consentId),
          inArray(oauthConsent.userId, owners),
        ),
      )
      .limit(1);
    if (!target?.userId) {
      return false;
    }
    const sameApp = and(
      eq(oauthConsent.clientId, target.clientId),
      eq(oauthConsent.userId, target.userId),
    );
    const ended = await this.db
      .select({ id: oauthConsent.id })
      .from(oauthConsent)
      .where(sameApp);
    await this.db.batch([
      this.db
        .delete(oauthAccessToken)
        .where(
          and(
            eq(oauthAccessToken.clientId, target.clientId),
            eq(oauthAccessToken.userId, target.userId),
          ),
        ),
      this.db
        .delete(oauthRefreshToken)
        .where(
          and(
            eq(oauthRefreshToken.clientId, target.clientId),
            eq(oauthRefreshToken.userId, target.userId),
          ),
        ),
      this.db.delete(oauthConsent).where(sameApp),
    ]);
    this.log.record('oauth.grant_revoked', {
      grantId: consentId,
      userId,
      grants: ended.length,
      reason: 'disconnected_by_user',
    });
    return true;
  }

  /**
   * Delete OAuth rows that are stale at `now`: expired tokens and client
   * assertions, approvals nobody has used for a long time (their tokens end
   * with them), and clients nobody has approved. Safe to run at any time and by
   * several requests at once.
   *
   * @param now - the time now, in Unix seconds
   */
  async purgeOAuthData(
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
    await this.db.batch([
      this.db.delete(oauthAccessToken).where(idleApproval(oauthAccessToken)),
      this.db.delete(oauthRefreshToken).where(idleApproval(oauthRefreshToken)),
      this.db
        .delete(oauthAccessToken)
        .where(lt(oauthAccessToken.expiresAt, expiredBefore)),
      this.db
        .delete(oauthRefreshToken)
        .where(lt(oauthRefreshToken.expiresAt, expiredBefore)),
      this.db
        .delete(oauthClientAssertion)
        .where(lt(oauthClientAssertion.expiresAt, expiredBefore)),
      this.db
        .delete(oauthConsent)
        .where(lt(oauthConsent.updatedAt, idleBefore)),
      this.db
        .delete(oauthClient)
        .where(
          and(
            lt(oauthClient.createdAt, unusedBefore),
            notInArray(
              oauthClient.clientId,
              this.db
                .select({ clientId: oauthConsent.clientId })
                .from(oauthConsent),
            ),
            notInArray(
              oauthClient.clientId,
              this.db
                .select({ clientId: oauthRefreshToken.clientId })
                .from(oauthRefreshToken),
            ),
          ),
        ),
    ]);
  }

  /**
   * The clean-ups a request may start in the background: stale OAuth rows and
   * idle rate-limit counters.
   *
   * @returns the two sweeps
   */
  sweeps(): Sweeps {
    return {
      purgeOAuth: async () => this.purgeOAuthData(),
      purgeRateLimits: async () =>
        new RateLimiter(
          new D1RateLimitStore(this.db.$client),
          systemClock,
        ).purge(IDLE_COUNTER_SECONDS),
    };
  }
}
