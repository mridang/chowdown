/**
 * @packageDocumentation
 *
 * The REST answer for a person who has used up a daily budget (see
 * `util/daily-budget.ts` for what the budgets are and how they are counted).
 */

import { services } from '@/domain/services';
import { problems } from '@/domain/pure/http/api';
import { countOf } from '@/domain/pure/format';
import type { BudgetService } from '@/domain/modules/budget';
import type { RateLimit } from '@/utils/limit';

/**
 * The 429 problem for a person who has used up `budget`, or null if the call may
 * go ahead. `what` finishes the sentence "You have used today's … allowance.".
 */
export async function budgetRefusal(
  budget: RateLimit,
  userId: number,
  what: string,
  spender: Pick<BudgetService, 'spend'> = services().budget,
): Promise<Response | null> {
  const retryAfter = await spender.spend(budget, userId);
  return retryAfter === undefined
    ? null
    : problems.rateLimited(
        // eslint-disable-next-line intl/prefer-intl -- the budget renews on whole hours, and countOf words the number
        `You have used today's ${what} allowance. It renews in about ${countOf(Math.ceil(retryAfter / 3600), 'hour')}.`,
        retryAfter,
      );
}
