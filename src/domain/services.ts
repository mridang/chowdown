/**
 * @packageDocumentation
 *
 * The composition root: the one place that builds the module services and
 * hands each the ports it needs. Entry points (routes, pages, the MCP endpoint)
 * call {@link services}; nothing else builds a service.
 *
 * @example
 * ```ts
 * import { services } from '@/domain/services';
 *
 * const retryAfter = await services().budget.spend(budget, userId);
 * const user = await services().identity.getCurrentUser();
 * ```
 */

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { runtime } from '@/lib/cloudflare';
import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { getDatabase } from '@/domain/db/client';
import {
  oauthAccessToken,
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource,
} from '@/domain/db/schema';
import { BudgetService } from '@/domain/modules/budget';
import { AccessTokenCache, DriveService } from '@/domain/modules/drive';
import { isDriveConnected } from '@/domain/pure/drive/access';
import {
  FavouriteRepository,
  FavouriteService,
} from '@/domain/modules/favourites';
import { createKeyedQueue } from '@/domain/pure/async';
import { IdentityService, UserRepository } from '@/domain/modules/identity';
import { SessionRepository, SessionService } from '@/domain/modules/session';
import { AppAuthFactory } from '@/domain/pure/signin';
import { ConnectionRepository } from '@/domain/modules/oauth';
import {
  ImportRepository,
  RecipeRepository,
  RecipeService,
} from '@/domain/modules/recipes';
import { EmbeddingRepository, SearchService } from '@/domain/modules/search';
import {
  D1AccountEraser,
  DeleteAccount,
  DeleteRecipe,
  ForgetRecipe,
  LoadCollection,
  LoadRecipe,
  MutateRecipe,
  PrepareImport,
  PruneEmbeddings,
  PruneOrphanEmbeddings,
  ReadAppPage,
  ReadRecipePage,
  SaveRecipe,
  StoreEmbedding,
  SyncDrive,
} from '@/domain/workflows';
import type { DriveAccounts, DriveSecrets } from '@/domain/modules/drive';
import type { RequestPlatform } from '@/domain/modules/identity';
import type { ConnectionOwners } from '@/domain/modules/oauth';

/** Every workflow, built for the current request. */
export interface Workflows {
  /** Erases a person and everything kept about them. */
  readonly deleteAccount: DeleteAccount;
  /** Deletes a recipe from Drive and from the cache. */
  readonly deleteRecipe: DeleteRecipe;
  /** Loads the signed-in person's collection, syncing and topping up around it. */
  readonly loadCollection: LoadCollection;
  /** Loads one recipe for its page. */
  readonly loadRecipe: LoadRecipe;
  /** Changes a recipe's file in Drive and refreshes its cache row. */
  readonly mutateRecipe: MutateRecipe;
  /** Turns the planned units of an import into drafts. */
  readonly prepareImport: PrepareImport;
  /** The `/app` grid's rows in one round trip. */
  readonly readAppPage: ReadAppPage;
  /** The recipe page's rows in one round trip. */
  readonly readRecipePage: ReadRecipePage;
  /** Refreshes a recipe's cache row and embedding after a write to Drive. */
  readonly saveRecipe: SaveRecipe;
  /** Brings the cache in line with a person's Drive folder. */
  readonly syncDrive: SyncDrive;
}

/** Every module service and the workflows, built for the current request. */
export interface Services {
  readonly budget: BudgetService;
  readonly connections: ConnectionRepository;
  readonly drive: DriveService;
  readonly favourites: FavouriteService;
  readonly identity: IdentityService;
  readonly recipes: RecipeService;
  readonly search: SearchService;
  readonly session: SessionService;
  readonly workflows: Workflows;
}

/** The OAuth server's tables, which the oauth module owns and Better Auth reads. */
const oauthTables = {
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};

/** Access tokens minted lately, shared by every request this isolate serves. */
const accessTokens = new AccessTokenCache();

/** The keys and client credentials the Drive link reads from the platform. */
const driveSecrets: DriveSecrets = {
  tokenKey: () => runtime.env().TOKEN_ENCRYPTION_KEY,
  clientId: () => runtime.env().GOOGLE_OAUTH_CLIENT_ID,
  clientSecret: () => runtime.env().GOOGLE_OAUTH_CLIENT_SECRET,
};

/** Orders the Drive updates for one recipe within this server instance. */
const fileUpdates = createKeyedQueue();

/**
 * The services of one request, each built when first asked for, so a call that
 * never reaches the database (a person with no Drive link, say) needs no
 * database to be bound.
 */
class RequestServices implements Services {
  /** The sign-in server and the request headers, from the platform. */
  private readonly platform: RequestPlatform = {
    headers: async () => headers(),
    sessionConfigured: () => Boolean(runtime.env().SESSION_SECRET),
    auth: () => {
      const env = runtime.env();
      const database = getDatabase();
      return new AppAuthFactory(new UserRepository(database), {
        ...this.session.tables,
        ...oauthTables,
      }).create({
        database,
        secret: env.SESSION_SECRET,
        google: {
          clientId: env.GOOGLE_OAUTH_CLIENT_ID,
          clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
        },
      });
    },
  };

  get budget(): BudgetService {
    return new BudgetService(new D1RateLimitStore(getDatabase().$client));
  }

  get connections(): ConnectionRepository {
    const owners: ConnectionOwners = {
      authUserIdsOf: async (appUserId) => this.session.authUserIdsOf(appUserId),
    };
    return new ConnectionRepository(getDatabase(), owners);
  }

  get session(): SessionService {
    return new SessionService(new SessionRepository(getDatabase()));
  }

  get identity(): IdentityService {
    const db = getDatabase();
    return new IdentityService(new UserRepository(db), this.platform);
  }

  get drive(): DriveService {
    const accounts: DriveAccounts = {
      setRecipesFolderId: async (userId, folderId) =>
        this.identity.users.setRecipesFolderId(userId, folderId),
      clearRefreshToken: async (userId, onlyIf) =>
        this.identity.users.clearRefreshToken(userId, onlyIf),
    };
    return new DriveService(accounts, driveSecrets, accessTokens);
  }

  get recipes(): RecipeService {
    const db = getDatabase();
    return new RecipeService(
      new RecipeRepository(db),
      new ImportRepository(db),
      {
        read: async (fileId, token) => this.drive.getFileContent(fileId, token),
      },
    );
  }

  get search(): SearchService {
    const db = getDatabase();
    return new SearchService(
      new EmbeddingRepository(db),
      {
        store: async (row) => new StoreEmbedding(db).run(row),
        prune: async (userId, keep) =>
          new PruneEmbeddings(db).run(userId, keep),
      },
      {
        read: async (fileId, token) => this.drive.getFileContent(fileId, token),
      },
      {
        list: async (userId, limit) =>
          this.recipes.recipes.listUnembedded(userId, limit),
      },
      {
        env: () => runtime.env(),
        background: (work) => {
          runtime.runInBackground(work);
        },
      },
    );
  }

  get favourites(): FavouriteService {
    const { drive, identity, recipes, workflows } = this;
    return new FavouriteService(
      new FavouriteRepository(getDatabase()),
      {
        accessToken: async (userId) => {
          const person = await identity.users.findById(userId);
          return person && isDriveConnected(person)
            ? drive.accessTokenFor(person)
            : null;
        },
        read: async (fileId, token) => drive.getFileContent(fileId, token),
        write: async (fileId, source, token) =>
          drive.updateRecipeFile(fileId, source, token),
        refresh: async (userId, fileId, source) => {
          const row = await recipes.recipes.findByFileId(userId, fileId);
          if (row) {
            await workflows.saveRecipe.run(
              userId,
              fileId,
              row.name,
              source,
              null,
              { embed: false },
            );
          }
        },
      },
      {
        serialise: fileUpdates.run,
        background: (work) => {
          runtime.runInBackground(work);
        },
      },
    );
  }

  get workflows(): Workflows {
    const db = getDatabase();
    const { drive, identity, recipes, search } = this;
    const platform = {
      background: (work: Promise<unknown>) => {
        runtime.runInBackground(work);
      },
      redirect,
    };
    const saveRecipe = new SaveRecipe(recipes, search);
    const readAppPage = new ReadAppPage(db);
    const readRecipePage = new ReadRecipePage(db);
    const syncDrive = new SyncDrive(
      drive,
      recipes,
      new PruneOrphanEmbeddings(db),
    );
    return {
      deleteAccount: new DeleteAccount(new D1AccountEraser(db)),
      deleteRecipe: new DeleteRecipe(
        drive,
        recipes,
        new ForgetRecipe(db),
        search,
      ),
      loadCollection: new LoadCollection(
        identity,
        identity.users,
        readAppPage,
        syncDrive,
        search,
        platform,
      ),
      loadRecipe: new LoadRecipe(
        identity,
        identity.users,
        drive,
        saveRecipe,
        readRecipePage,
        platform,
      ),
      mutateRecipe: new MutateRecipe(drive, recipes, saveRecipe),
      prepareImport: new PrepareImport(() => runtime.env()),
      readAppPage,
      readRecipePage,
      saveRecipe,
      syncDrive,
    };
  }
}

/** The services of the request being served. */
export function services(): Services {
  return new RequestServices();
}
