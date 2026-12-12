/**
 * @packageDocumentation
 *
 * The signed-in person's recipe collection, loaded the way every page that
 * lists recipes needs it: from the D1 cache in a single round trip, with the
 * Drive sync and the embeddings top-up kicked off around it. The recipe grid
 * and the signed-in home both start here, so they redirect, sync and refresh
 * in exactly the same way.
 */

import { ENDED_SESSION_PATH } from '@/domain/modules/identity/app';
import {
  DriveNotConnectedError,
  isDriveConnected,
  wasDriveConnected,
} from '@/domain/modules/drive/access';
import { sessionIsCurrent } from '@/domain/modules/identity/session';
import type {
  IdentityService,
  UserRepository,
} from '@/domain/modules/identity';
import type { SearchService } from '@/domain/modules/search';
import type { User } from '@/domain/modules/identity/users';
import type { AppPageRows } from '@/domain/workflows/read-recipe-page';

/** Whether the person's Google Drive is connected, and how to word asking again. */
export interface DriveStatus {
  readonly connected: boolean;
  /** Not connected now, but was: Google stopped accepting the login. */
  readonly reconnect: boolean;
  /** Connected, but Drive could not be reached just now (so an empty list is not the truth). */
  readonly unreachable: boolean;
}

/** What the pages need: the cached recipe rows and which of them are hearted. */
export interface Collection {
  readonly recipes: AppPageRows['recipes'];
  /** Drive file ids the user has hearted. */
  readonly favouriteIds: readonly string[];
  /** Whether recipes can be synced from (and saved to) their Drive. */
  readonly drive: DriveStatus;
}

/** How many missing embeddings one visit tops up. */
const BACKFILL_PER_VISIT = 20;

/** What the collection loader asks of the platform. */
export interface CollectionPlatform {
  /** Run work after the response, without waiting for it. */
  background(work: Promise<unknown>): void;
  /** Send the visitor elsewhere; never returns. */
  redirect(to: string): never;
}

/** The collaborators of {@link LoadCollection}, shared with its helpers. */
interface CollectionTools {
  readonly users: Pick<
    UserRepository,
    'claimDriveLease' | 'claimBackfillLease'
  >;
  readonly sync: { run(user: Readonly<User>): Promise<number> };
  readonly search: Pick<SearchService, 'backfill'>;
}

/**
 * Sync a first-time visitor's Drive and wait for it, since there is nothing
 * cached to show yet. A rejected login was cleared by the sync; anything else
 * (a network blip) just leaves the list empty until the next visit. If a sync
 * started within the last minute (a second tab, or an empty library being
 * reloaded) this view does not begin another and shows what is cached.
 */
async function syncFirstVisit(
  tools: CollectionTools,
  user: Readonly<User>,
): Promise<{ readonly connected: boolean; readonly unreachable: boolean }> {
  try {
    if (!(await tools.users.claimDriveLease(user.id))) {
      return { connected: true, unreachable: false };
    }
    await tools.sync.run(user);
    return { connected: true, unreachable: false };
  } catch (error) {
    const connected = !(error instanceof DriveNotConnectedError);
    return { connected, unreachable: connected };
  }
}

/**
 * Refresh the cache from Drive unless a sync started within the last minute.
 * Runs in the background, so the check costs the view nothing; a refresh loop
 * or a second open tab finds the turn taken and does no work.
 */
async function syncIfDue(
  tools: CollectionTools,
  user: Readonly<User>,
): Promise<void> {
  if (await tools.users.claimDriveLease(user.id)) {
    await tools.sync.run(user);
  }
}

/** Embed missing recipes unless another request is already doing it. */
async function backfillIfFree(
  tools: CollectionTools,
  userId: number,
): Promise<void> {
  if (await tools.users.claimBackfillLease(userId)) {
    await tools.search.backfill(userId, BACKFILL_PER_VISIT);
  }
}

/** Loads the recipe collection of the signed-in person. */
export class LoadCollection {
  /**
   * @param identity - the signed-in session
   * @param users - the leases that keep two requests from the same work
   * @param pageRows - reads the user, the cached recipes and the hearts
   * @param sync - brings the cache in line with Drive
   * @param search - tops up missing embeddings
   * @param platform - background work and redirects
   */
  constructor(
    private readonly identity: Pick<IdentityService, 'getSession'>,
    readonly users: Pick<
      UserRepository,
      'claimDriveLease' | 'claimBackfillLease'
    >,
    private readonly pageRows: { run(userId: number): Promise<AppPageRows> },
    readonly sync: { run(user: Readonly<User>): Promise<number> },
    readonly search: Pick<SearchService, 'backfill'>,
    private readonly platform: CollectionPlatform,
  ) {}

  /**
   * Load the collection for the signed-in person, or redirect.
   *
   * Identity comes from the signed cookie, and the user, the cached recipes
   * come back in ONE D1 round trip (the same read confirms the session has not
   * been ended); no Google or Drive call sits on the fast path. Someone signed
   * out goes home; a session that has been ended goes through the route that
   * clears it. Someone signed in without a Drive connection (never made, or
   * Google rejected it) gets whatever is cached and a `drive` status the page
   * turns into an offer to connect; nothing is synced for them.
   */
  async run(): Promise<Collection> {
    const { platform, identity, pageRows } = this;
    const session = (await identity.getSession()) ?? platform.redirect('/');
    const first = await pageRows.run(session.uid);
    const user =
      first.user && sessionIsCurrent(session, first.user.session_epoch)
        ? first.user
        : platform.redirect(ENDED_SESSION_PATH);

    const hasDrive = isDriveConnected(user);
    const isFirstVisit = hasDrive && first.recipes.length === 0;
    const status = isFirstVisit
      ? await syncFirstVisit(this, user)
      : { connected: hasDrive, unreachable: false };
    const { recipes, favouriteIds } = isFirstVisit
      ? await pageRows.run(session.uid)
      : first;

    if (hasDrive && !isFirstVisit) {
      platform.background(syncIfDue(this, user));
    }
    if (
      recipes.some(
        (recipe) => !recipe.parse_error && recipe.embedded_at === null,
      )
    ) {
      platform.background(backfillIfFree(this, session.uid));
    }
    return {
      recipes,
      favouriteIds,
      drive: {
        connected: status.connected,
        reconnect: !status.connected && wasDriveConnected(user),
        unreachable: status.unreachable && recipes.length === 0,
      },
    };
  }
}
