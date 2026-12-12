/**
 * @packageDocumentation
 *
 * The one rule that makes a session revocable. A signature and an expiry only
 * prove a session was issued by us once; the epoch ties it to the person's row,
 * so "sign out everywhere" can end every session at a stroke. It is a plain
 * comparison with no state, shared by the page workflows.
 */

/**
 * Whether a session is still the current generation for its person: the epoch
 * it carries (0 for one issued before epochs existed) equals the epoch in the
 * database.
 *
 * @param payload - the session's claims
 * @param dbEpoch - the epoch the database holds for the person
 * @returns true when the session has not been ended
 */
export function sessionIsCurrent(
  payload: Readonly<{ ep?: number }>,
  dbEpoch: number,
): boolean {
  return (payload.ep ?? 0) === dbEpoch;
}
