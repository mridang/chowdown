/**
 * @packageDocumentation
 *
 * The async helpers the domain layer shares: a per-key queue that keeps
 * read-modify-write jobs on one resource from interleaving, and a sequential
 * map for steps that must not run at once. Import from here, not from the
 * individual files.
 */
export {
  createKeyedQueue,
  type KeyedQueue,
} from '@/domain/pure/async/keyed-queue';
export { mapSequentially } from '@/domain/pure/async/map-sequentially';
