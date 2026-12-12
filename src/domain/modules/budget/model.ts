/**
 * @packageDocumentation
 *
 * What a person may spend each day on the calls that cost model time. Imports
 * are the dearest: each unit is a fetch plus up to two model calls, and one
 * import holds up to ten units.
 */

import type { RateLimit } from '@/utils/limit';

/** Seconds in a day, the window of every budget. */
const DAY_SECONDS = 86_400;

/** The daily budgets, each with its own counter name and a full-day window. */
export const DAILY_BUDGETS = {
  import: { name: 'budget-import', limit: 30, windowSeconds: DAY_SECONDS },
  suggest: { name: 'budget-suggest', limit: 200, windowSeconds: DAY_SECONDS },
  /** Tools that call a model on an assistant's behalf (importing, tagging, adding). */
  assistantModel: {
    name: 'budget-assistant-model',
    limit: 200,
    windowSeconds: DAY_SECONDS,
  },
} as const satisfies Readonly<Record<string, RateLimit>>;
