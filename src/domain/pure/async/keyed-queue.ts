/**
 * @packageDocumentation
 *
 * Run jobs one at a time per key. Used where several requests can ask for the
 * same read-modify-write on one resource (hearting a recipe rewrites its file
 * in Drive) and letting them interleave would lose one of the writes.
 *
 * Like the access-token cache this is deliberately stateful: the queue lives in
 * the memory of one running Worker instance, so it serialises requests that
 * land on the same instance (which, for a person clicking quickly, is nearly
 * all of them) and is a cheap no-op for the rest. Jobs must therefore also be
 * safe to run twice at once.
 */

/** A queue that runs the jobs for one key in order, one at a time. */
export interface KeyedQueue {
  /**
   * Run `job` after every job already queued under `key` has finished. If a
   * job for the key is queued but has not started yet, no second one is added:
   * the caller gets that job's result instead. That is only right for jobs that
   * decide what to do when they START (by reading the current state), so one
   * waiting job does the work of any number of identical requests.
   */
  readonly run: (key: string, job: () => Promise<void>) => Promise<void>;
}

/**
 * Make an empty queue. Each key has its own chain of jobs. The chain for a key
 * is dropped as soon as its last job settles, so a queue holds no memory for
 * keys that are idle. A job that throws rejects the promise its caller received,
 * and the jobs queued after it still run.
 */
export function createKeyedQueue(): KeyedQueue {
  const tails = new Map<string, Promise<void>>();
  const waiting = new Map<string, Promise<void>>();
  return {
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- callers rely on a second request for a waiting key getting back the very same promise, which an async function would replace with a new one
    run: (key, job) => {
      const queued = waiting.get(key);
      if (queued) {
        return queued;
      }
      const after = tails.get(key) ?? Promise.resolve();
      const next = after.then(async () => {
        // eslint-disable-next-line functional/immutable-data -- the queue is two maps updated in place by design
        waiting.delete(key);
        return job();
      });
      const settled = next.then(() => undefined).catch(() => undefined);
      // eslint-disable-next-line functional/immutable-data -- the queue is two maps updated in place by design
      waiting.set(key, next);
      // eslint-disable-next-line functional/immutable-data -- the queue is two maps updated in place by design
      tails.set(key, settled);
      const forget = (): void => {
        if (tails.get(key) === settled) {
          // eslint-disable-next-line functional/immutable-data -- the queue is two maps updated in place by design
          tails.delete(key);
        }
      };
      settled.then(forget).catch(() => undefined);
      return next;
    },
  };
}
