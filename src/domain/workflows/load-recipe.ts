/**
 * @packageDocumentation
 *
 * Loads everything the recipe page shows for one recipe. It lives here, not in
 * the page file, so the page stays a short composition of sections and the
 * redirect-and-fallback logic has one home.
 *
 * The page reads the recipe in a **single D1 round trip**, with no Google or
 * Drive call: the user id comes from the signed session cookie, and the recipe,
 * favourite flag, precomputed similar list (with the similar recipes' own rows)
 * and the unit preference come back as one batch. Only a recipe that isn't in
 * the cache yet falls back to Drive once, and is indexed so the next view is
 * fast.
 */

import { ENDED_SESSION_PATH } from '@/domain/modules/identity/app';
import { entityTag } from '@/domain/pure/http/api';
import {
  DriveNotConnectedError,
  isDriveConnected,
} from '@/domain/modules/drive/access';
import { sessionIsCurrent } from '@/domain/modules/identity/session';
import { toneFor } from '@/domain/pure/recipe/card-style';
import { extractNotes, parseRecipe, sourceUrlOf } from '@/domain/pure/cooklang';
import { minutesOf } from '@/domain/pure/recipe/minutes';
import { initialUnits } from '@/domain/pure/recipe/page-view';
import { similarCards } from '@/domain/pure/recipe/similar-cards';
import { rowTags } from '@/domain/pure/recipe/tags';
import type { UnitChoice } from '@/domain/pure/recipe/page-view';
import type { Note, ParsedRecipe } from '@/domain/pure/cooklang';
import type { CardRecipe } from '@/domain/pure/recipe/card-data';
import type { Tone } from '@/domain/pure/recipe/card-style';
import type { RecipeTags } from '@/domain/pure/recipe/tags';
import type { DriveService } from '@/domain/modules/drive';
import type {
  IdentityService,
  UserRepository,
} from '@/domain/modules/identity';
import type { User } from '@/domain/modules/identity/users';
import type { RecipePageRows } from '@/domain/workflows/read-recipe-page';

/** What the recipe page shows. */
export interface RecipePageData {
  readonly recipe: ParsedRecipe;
  /** The entity tag of the recipe's file, to send as `If-Match` when editing it. */
  readonly etag: string;
  readonly notes: readonly Note[];
  readonly favourite: boolean;
  /** The recipe's curated tags, worked out from its source. */
  readonly tags: RecipeTags;
  /** Total time in minutes, when the recipe says. */
  readonly minutes?: number;
  /** The address the recipe was saved from, when it has one. */
  readonly sourceUrl?: string;
  /** A soft colour for the photo tile when there is no photo. */
  readonly tone: Tone;
  /** Where the units switch starts (the user's saved preference, if any). */
  readonly units: UnitChoice;
  /** Similar recipes, best first, ready to render as cards. */
  readonly similar: readonly CardRecipe[];
}

/** What reading a recipe the cache didn't have from Drive came to. */
type DriveLookup =
  | { readonly status: 'loaded'; readonly rows: RecipePageRows }
  /** Not in Drive either, or Drive failed for a passing reason. */
  | { readonly status: 'missing' }
  /** Google stopped accepting the login while we looked. */
  | { readonly status: 'lapsed' };

/** Writes a recipe into the cache after it was read from Drive. */
export interface RecipeIndexer {
  /** Refresh the cached row and embed the recipe. */
  run(
    userId: number,
    fileId: string,
    name: string,
    source: string,
    modifiedTime: string | null,
  ): Promise<void>;
}

/** What the recipe loader asks of the platform. */
export interface RecipePlatform {
  /** Send the visitor elsewhere; never returns. */
  redirect(to: string): never;
}

/** The collaborators of {@link LoadRecipe}, shared with its helpers. */
interface RecipeTools {
  readonly identity: Pick<IdentityService, 'getSession' | 'getCurrentUser'>;
  readonly users: Pick<UserRepository, 'claimDriveLease'>;
  readonly platform: RecipePlatform;
  readonly drive: Pick<
    DriveService,
    'accessTokenFor' | 'recipesFolderFor' | 'listRecipeFiles' | 'getFileContent'
  >;
  readonly indexer: RecipeIndexer;
  readonly pageRows: {
    run(userId: number, id: string): Promise<RecipePageRows>;
  };
}

/**
 * Read one recipe the cache has never seen from Drive, index it so the next
 * view is fast, and re-read the page rows. (The redirects stay with the
 * caller: a redirect thrown inside a `try` would be swallowed.)
 */
async function lookUpInDrive(
  tools: RecipeTools,
  uid: number,
  user: Readonly<User>,
  id: string,
): Promise<DriveLookup> {
  try {
    const token = await tools.drive.accessTokenFor(user);
    const folderId = await tools.drive.recipesFolderFor(user, token);
    const files = await tools.drive.listRecipeFiles(folderId, token);
    const file = files.find((f) => f.id === id);
    if (!file) {
      return { status: 'missing' };
    }
    const source = await tools.drive.getFileContent(file.id, token);
    await tools.indexer.run(
      user.id,
      id,
      file.name,
      source,
      file.modifiedTime ?? null,
    );
    return { status: 'loaded', rows: await tools.pageRows.run(uid, id) };
  } catch (error) {
    return error instanceof DriveNotConnectedError
      ? { status: 'lapsed' }
      : { status: 'missing' };
  }
}

/**
 * The page rows of a recipe the cache has never seen: read from Drive once.
 * Redirects when Drive cannot be used, and returns null when the recipe is not
 * there either.
 */
async function rowsFromDrive(
  tools: RecipeTools,
  uid: number,
  id: string,
): Promise<RecipePageRows | null> {
  const { platform, identity, users } = tools;
  const user = (await identity.getCurrentUser()) ?? platform.redirect('/');
  if (!isDriveConnected(user)) {
    platform.redirect('/app');
  }
  if (!(await users.claimDriveLease(user.id))) {
    return null;
  }
  const found = await lookUpInDrive(tools, uid, user, id);
  if (found.status === 'lapsed') {
    platform.redirect('/app');
  }
  return found.status === 'loaded' ? found.rows : null;
}

/** Loads one recipe for its page. */
export class LoadRecipe {
  /**
   * @param identity - the signed-in session and user
   * @param users - the lease that limits how often Drive is listed
   * @param drive - the person's Drive
   * @param indexer - caches a recipe read from Drive
   * @param pageRows - reads the page's rows in one round trip
   * @param platform - redirects
   */
  constructor(
    readonly identity: RecipeTools['identity'],
    readonly users: RecipeTools['users'],
    readonly drive: RecipeTools['drive'],
    readonly indexer: RecipeIndexer,
    readonly pageRows: RecipeTools['pageRows'],
    readonly platform: RecipePlatform,
  ) {}

  /**
   * The page data for a recipe, or null when it can't be found. Redirects when
   * there is no way to look (signed out, the session ended, or no Drive
   * connected).
   *
   * The Drive fallback lists the whole folder, so it is only taken when the
   * person's last Drive sync started over a minute ago: otherwise the cache is
   * as fresh as Drive would be, the id is simply unknown, and a stranger's
   * made-up ids cannot be used to make us list the folder over and over.
   */
  async run(id: string): Promise<RecipePageData | null> {
    const { platform, identity, pageRows } = this;
    const session = (await identity.getSession()) ?? platform.redirect('/');
    const cached = await pageRows.run(session.uid, id);
    if (
      cached.sessionEpoch === undefined ||
      !sessionIsCurrent(session, cached.sessionEpoch)
    ) {
      platform.redirect(ENDED_SESSION_PATH);
    }
    const rows = cached.recipe
      ? cached
      : await rowsFromDrive(this, session.uid, id);
    if (!rows?.recipe) {
      return null;
    }
    const recipe = parseRecipe(rows.recipe.source, rows.recipe.name);
    const time = recipe.metadata.find(([k]) => k.toLowerCase() === 'time')?.[1];
    return {
      recipe,
      etag: await entityTag(rows.recipe.source),
      notes: extractNotes(rows.recipe.source),
      favourite: rows.favourite,
      tags: rowTags(rows.recipe, recipe),
      minutes: minutesOf(time),
      sourceUrl: sourceUrlOf(rows.recipe.source),
      tone: toneFor(id),
      units: initialUnits(rows.units),
      similar: similarCards(rows),
    };
  }
}
