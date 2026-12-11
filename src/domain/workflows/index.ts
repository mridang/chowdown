/**
 * @packageDocumentation
 *
 * Business actions that change state in two or more modules. Each is one
 * function that takes module services as arguments.
 *
 * @example
 * ```ts
 * import { deleteAccount } from '@/domain/workflows';
 * import { services } from '@/domain/services';
 *
 * await deleteAccount(services().accountEraser, user.id);
 * ```
 */

export { deleteAccount, type AccountEraser } from './delete-account';
