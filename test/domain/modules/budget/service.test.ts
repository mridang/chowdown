import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';

import { BudgetService, DAILY_BUDGETS } from '@/domain/modules/budget';
import { D1RateLimitStore } from '@/lib/cloudflare/database/rate-limits';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteD1 } from '../../../fixtures/db/sqlite-d1';
import type { RateLimit, RateLimitStore } from '@/utils/limit';

const NOW = 1_800_000_000;
const SMALL: RateLimit = {
  name: 'budget-test',
  limit: 3,
  windowSeconds: 86_400,
};

let store: RateLimitStore;

beforeEach(() => {
  store = new D1RateLimitStore(sqliteD1(...APP_MIGRATIONS).d1);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('DAILY_BUDGETS', () => {
  it('are all a full day long and each has its own counter name', () => {
    const budgets = Object.values(DAILY_BUDGETS);
    for (const budget of budgets) {
      expect(budget.windowSeconds).toBe(86_400);
    }
    expect(new Set(budgets.map((b) => b.name)).size).toBe(budgets.length);
  });
});

describe('BudgetService.spend', () => {
  it('lets calls through until the budget is used, then says when it renews', async () => {
    for (let index = 0; index < 3; index += 1) {
      expect(
        await new BudgetService(store, () => NOW + index).spend(SMALL, 7),
      ).toBeUndefined();
    }
    const wait = await new BudgetService(store, () => NOW + 10).spend(SMALL, 7);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(86_400);
  });

  it('counts each person on their own', async () => {
    for (let index = 0; index < 3; index += 1) {
      await new BudgetService(store, () => NOW).spend(SMALL, 7);
    }
    expect(
      await new BudgetService(store, () => NOW).spend(SMALL, 7),
    ).toBeDefined();
    expect(
      await new BudgetService(store, () => NOW).spend(SMALL, 8),
    ).toBeUndefined();
  });

  it('counts each budget on its own', async () => {
    const other: RateLimit = { ...SMALL, name: 'budget-other' };
    for (let index = 0; index < 3; index += 1) {
      await new BudgetService(store, () => NOW).spend(SMALL, 7);
    }
    expect(
      await new BudgetService(store, () => NOW).spend(other, 7),
    ).toBeUndefined();
  });

  it('starts again once the day has passed', async () => {
    for (let index = 0; index < 4; index += 1) {
      await new BudgetService(store, () => NOW).spend(SMALL, 7);
    }
    expect(
      await new BudgetService(store, () => NOW + 86_401).spend(SMALL, 7),
    ).toBeUndefined();
  });

  it('lets the call through, and logs, when the counter cannot be reached', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken: RateLimitStore = {
      hit: async () => {
        throw new Error('down');
      },
      purge: async () => {},
    };
    expect(await new BudgetService(broken).spend(SMALL, 7)).toBeUndefined();
    expect(spy).toHaveBeenCalled();
  });
});
