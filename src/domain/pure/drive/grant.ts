/**
 * @packageDocumentation
 *
 * Deciding whether a Google round trip made to connect Drive actually gave us
 * Drive. The right Google account must have approved it, the person must not
 * have unticked the Drive permission, and Google must have sent a refresh token.
 * Each failure has its own fixed outcome for the person and a line for our logs.
 * Nothing Google sent back is ever shown.
 */

import { grantedDrive } from '@/domain/pure/drive/oauth';
import type { DriveAttempt } from '@/domain/pure/drive/access';
import type { TokenResponse } from '@/domain/pure/drive/google';

/** The facts that the Drive grant check decides on, taken from the callback and the code exchange. */
export interface DriveGrant {
  /** The Google account that just approved the grant, which is the `sub` from userinfo. */
  readonly approvedBy: string;
  /** The Google account that the signed-in person signed in with. */
  readonly signedInAs: string;
  /** The parts of Google's token answer that the check reads. */
  readonly tokens: Pick<TokenResponse, 'scope' | 'refresh_token'>;
}

/** Whether to store the refresh token, or how to send the person back to connect again. */
export type DriveGrantCheck =
  | { readonly ok: true; readonly refreshToken: string }
  | {
      readonly ok: false;
      /** What to tell the person, as the `?drive=` value. */
      readonly result: DriveAttempt;
      /** What to log, when the failure is worth a log line. */
      readonly log?: string;
    };

/**
 * Check a Drive grant in a fixed order: the approving account first, then the
 * Drive permission, then the refresh token. The first failure decides the outcome.
 *
 * @param grant - The facts from the callback and the code exchange.
 * @returns The refresh token to store, or the outcome and log line for a failed check.
 */
export function checkDriveGrant(grant: DriveGrant): DriveGrantCheck {
  if (grant.approvedBy !== grant.signedInAs) {
    return {
      ok: false,
      result: 'error',
      log: '[auth callback] drive grant from a different account',
    };
  }
  if (!grantedDrive(grant.tokens.scope)) {
    return { ok: false, result: 'denied' };
  }
  return grant.tokens.refresh_token
    ? { ok: true, refreshToken: grant.tokens.refresh_token }
    : {
        ok: false,
        result: 'error',
        log: '[auth callback] drive grant carried no refresh token',
      };
}
