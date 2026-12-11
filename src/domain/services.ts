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

import { runtime } from '@/lib/cloudflare';
import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { getDatabase } from '@/domain/db/client';
import { BudgetService } from '@/domain/modules/budget';
import { DriveService, createAccessTokenCache } from '@/domain/modules/drive';
import { D1AccountEraser } from '@/domain/db/account';
import {
  ConnectionRepository,
  IdentityService,
  UserRepository,
  createAppAuth,
} from '@/domain/modules/identity';
import {
  NEUTRAL_CLIENT_NAME,
  clientIdentity,
  logSecurityEvent,
  sanitiseDisplayName,
} from '@/domain/modules/oauth';
import {
  ImportRepository,
  RecipeRepository,
  RecipeService,
} from '@/domain/modules/recipes';
import type { AccountEraser } from '@/domain/workflows';
import type { DriveAccounts, DriveSecrets } from '@/domain/modules/drive';
import type {
  ConnectionNaming,
  RequestPlatform,
} from '@/domain/modules/identity';

/** Every module service, built for the current request. */
export interface Services {
  readonly budget: BudgetService;
  readonly drive: DriveService;
  /** Erases a person from the database; see the `deleteAccount` workflow. */
  readonly accountEraser: AccountEraser;
  readonly identity: IdentityService;
  readonly recipes: RecipeService;
}

/** How a connected app is named and its end recorded, from the oauth module. */
const connectionNaming: ConnectionNaming = {
  domainOf: (clientId) => {
    const identity = clientIdentity({
      clientId,
      kind: clientId.startsWith('https://') ? 'cimd' : 'dcr',
    });
    return identity.kind === 'domain' ? identity.domain : null;
  },
  displayName: (raw) => sanitiseDisplayName(raw, NEUTRAL_CLIENT_NAME),
  revoked: (fields) => {
    logSecurityEvent('oauth.grant_revoked', fields);
  },
};

/** Access tokens minted lately, shared by every request this isolate serves. */
const accessTokens = createAccessTokenCache();

/** The keys and client credentials the Drive link reads from the platform. */
const driveSecrets: DriveSecrets = {
  tokenKey: () => runtime.env().TOKEN_ENCRYPTION_KEY,
  clientId: () => runtime.env().GOOGLE_OAUTH_CLIENT_ID,
  clientSecret: () => runtime.env().GOOGLE_OAUTH_CLIENT_SECRET,
};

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
      return createAppAuth({
        database: getDatabase(),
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

  get identity(): IdentityService {
    const db = getDatabase();
    return new IdentityService(
      new UserRepository(db),
      new ConnectionRepository(db, connectionNaming),
      this.platform,
    );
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
    );
  }

  get accountEraser(): AccountEraser {
    return new D1AccountEraser(getDatabase());
  }
}

/** The services of the request being served. */
export function services(): Services {
  return new RequestServices();
}
