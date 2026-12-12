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
import type {
  ConnectionNaming,
  RequestPlatform,
} from '@/domain/modules/identity';

/** Every module service, built for the current request. */
export interface Services {
  readonly budget: BudgetService;
  readonly identity: IdentityService;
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

/** Build the services against the current request's database. */
export function services(): Services {
  const db = getDatabase();
  const platform: RequestPlatform = {
    headers: async () => headers(),
    sessionConfigured: () => Boolean(runtime.env().SESSION_SECRET),
    auth: () => {
      const env = runtime.env();
      return createAppAuth({
        database: db,
        secret: env.SESSION_SECRET,
        google: {
          clientId: env.GOOGLE_OAUTH_CLIENT_ID,
          clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
        },
      });
    },
  };
  return {
    budget: new BudgetService(new D1RateLimitStore(db.$client)),
    identity: new IdentityService(
      new UserRepository(db),
      new ConnectionRepository(db, connectionNaming),
      platform,
    ),
  };
}
