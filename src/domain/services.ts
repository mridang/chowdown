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
 * ```
 */

import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { getDatabase } from '@/domain/db/client';
import { BudgetService } from '@/domain/modules/budget';

/** Every module service, built for the current request. */
export interface Services {
  readonly budget: BudgetService;
}

/** Build the services against the current request's database. */
export function services(): Services {
  const db = getDatabase();
  return { budget: new BudgetService(new D1RateLimitStore(db.$client)) };
}
