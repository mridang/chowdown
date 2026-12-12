/**
 * @packageDocumentation
 *
 * Daily usage limits for the calls that cost model time.
 *
 * @example
 * ```ts
 * import { BudgetService, DAILY_BUDGETS } from '@/domain/modules/budget';
 *
 * const budget = new BudgetService(store);
 * const retryAfter = await budget.spend(DAILY_BUDGETS.import, userId);
 * if (retryAfter !== undefined) {
 *   // used up: renews in `retryAfter` seconds
 * }
 * ```
 */

export { DAILY_BUDGETS } from './model';
export { BudgetService } from './service';
export type { BudgetStore } from './ports';
