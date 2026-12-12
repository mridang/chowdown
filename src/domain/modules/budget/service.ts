/**
 * @packageDocumentation
 *
 * Daily budgets for the calls that cost model time. The edge limits cap how
 * fast a person can go, but a patient script that stays under them still adds up
 * over a day. A budget is a durable count in D1 (the `rate_limits` table, with a
 * 24-hour window), so it survives restarts and is the same in every location.
 *
 * A budget fails open: if the counter cannot be reached the call goes ahead,
 * because a fault in bookkeeping must not stop a person using the app.
 */

import { RateLimiter } from '@/utils/limit';
import { errorMessage, logError } from '@/utils/log';
import type { RateLimit } from '@/utils/limit';
import type { BudgetStore } from './ports';

/**
 * Spends the daily budgets of the people who use the app. Callers refuse the
 * request when `spend` answers with a number of seconds to wait.
 */
export class BudgetService {
  /**
   * @param store - where the counters live
   * @param now - the time in seconds; defaults to the clock
   */
  constructor(
    private readonly store: BudgetStore,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  /**
   * Spend one unit of `budget` for a person. Returns the seconds until the
   * budget renews if it is used up, or undefined if the call may go ahead
   * (including when the counter cannot be reached).
   */
  async spend(budget: RateLimit, userId: number): Promise<number | undefined> {
    try {
      const decision = await new RateLimiter(this.store, {
        nowSeconds: this.now,
      }).check(budget, `u:${userId}`);
      return decision.allowed ? undefined : decision.retryAfterSeconds;
    } catch (error) {
      logError({ event: 'budget.counter_failed', error: errorMessage(error) });
      return undefined;
    }
  }
}
