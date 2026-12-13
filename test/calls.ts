import { jest } from '@jest/globals';

/**
 * `fn` (a mock) seen as a plain mock, for `expect(asCalls(deps.save)).toHaveBeenCalledWith(…)`.
 * Asserting directly on a function whose parameters mention the database's types makes
 * TypeScript expand those types without end (error TS2589); viewing the mock through
 * the plain signature compares the calls and nothing else.
 */
export function asCalls(fn: unknown): jest.Mock {
  if (!jest.isMockFunction(fn)) {
    throw new TypeError('asCalls expects a jest mock function');
  }
  return fn;
}
