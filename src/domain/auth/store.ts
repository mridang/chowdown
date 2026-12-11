/**
 * @packageDocumentation
 *
 * How the sign-in code reaches this app's users table: load one by id, and read
 * or bump the session epoch. The epoch is what ends cached views of a person's
 * recipes when they sign out everywhere; the sessions themselves are Better
 * Auth's.
 */

import {
  bumpSessionEpoch as bumpEpoch,
  getSessionEpoch as readEpoch,
  getUserById as findUser,
} from '@/domain/db/users';
import { getDatabase } from '@/domain/db/client';
import type { User } from '@/domain/db/users';

/** The person with this id, or undefined when there is none. */
export async function getUserById(id: number): Promise<User | undefined> {
  return findUser(getDatabase(), id);
}

/** The epoch the person's sessions must carry, or undefined when the account is gone. */
export async function getSessionEpoch(id: number): Promise<number | undefined> {
  return readEpoch(getDatabase(), id);
}

/** End every session the person has, on every device. */
export async function bumpSessionEpoch(id: number): Promise<void> {
  return bumpEpoch(getDatabase(), id);
}

export { type User } from '@/domain/db/users';
