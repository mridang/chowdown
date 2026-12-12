/**
 * @packageDocumentation
 *
 * The Google side of connecting Drive, which is a step of its own after signing
 * in. It holds the scope that is asked for and the consent address. Minting and
 * revoking tokens is the drive module's service.
 *
 * Connecting Drive adds `drive.file` (per-file Drive access to what the app
 * creates) on top of the identity grant. All of these scopes are non-sensitive,
 * so the app needs no Google security assessment.
 */

import { GoogleOAuthClient } from '@/domain/pure/drive/google';

/** Splits a space-separated scope string, the form Google uses for granted scopes. */
const WHITESPACE_RUN = /\s+/u;

/** The one Drive permission chowdown uses: access to files the app itself created. */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

/**
 * What connecting Drive asks for. `openid` rides along so the answer says which
 * Google account approved it, and that account is checked against the signed-in
 * person. Google already holds the identity grant, so `openid` adds nothing to
 * the consent screen.
 */
export const DRIVE_SCOPES = ['openid', DRIVE_SCOPE] as const;

/**
 * Whether a token response's granted scopes include Drive access. A missing
 * scope string counts as no scopes at all.
 *
 * @param scope - The `scope` field of Google's token answer.
 * @returns `true` when `drive.file` is among the granted scopes.
 */
export function grantedDrive(scope: string | undefined): boolean {
  return (scope ?? '').split(WHITESPACE_RUN).includes(DRIVE_SCOPE);
}

/**
 * The Google consent URL for connecting Drive. It asks for `drive.file` on top of
 * what the person already granted (`include_granted_scopes`). `access_type=offline`
 * with `prompt=consent` makes Google issue a refresh token, which Google otherwise
 * leaves out of later silent grants. `loginHint` keeps the account chooser on the
 * signed-in account.
 *
 * @param params - The client id, the redirect URI, the state value, and the account to hint at if any.
 * @returns The full consent URL.
 */
export function buildDriveAuthUrl(
  params: Readonly<{
    clientId: string;
    redirectUri: string;
    state: string;
    loginHint?: string;
  }>,
): string {
  return new GoogleOAuthClient({ clientId: params.clientId }).authUrl({
    redirectUri: params.redirectUri,
    state: params.state,
    scopes: DRIVE_SCOPES,
    extra: {
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      ...(params.loginHint ? { login_hint: params.loginHint } : {}),
    },
  });
}
