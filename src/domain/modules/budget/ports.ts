/**
 * @packageDocumentation
 *
 * What the budget module needs from outside: a durable counter store. The
 * composition root satisfies it with the D1-backed `rate_limits` table.
 */

/** Where the counters live; a budget is a counter with a 24-hour window. */
export interface BudgetStore {
  /**
   * Record a hit on `key` at `now` (seconds). A counter whose window has run
   * out starts again at one. Answers the count, this hit included, and when
   * the window opened.
   */
  hit(
    key: string,
    now: number,
    windowSeconds: number,
  ): Promise<Readonly<{ count: number; windowStart: number }>>;
  /** Forget counters whose window opened before `before` (seconds). */
  purge(before: number): Promise<void>;
}
