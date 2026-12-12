/**
 * @packageDocumentation
 *
 * What the identity module needs from outside, as small interfaces it declares
 * itself. The composition root builds an object that satisfies each one.
 */

import type { AppAuth } from './model';

/** The platform pieces that identify the request being served. */
export interface RequestPlatform {
  /** The headers of the request being served (Next.js `headers()`). */
  headers(): Promise<Headers>;
  /** Whether the session secret is set, so a session can be read at all. */
  sessionConfigured(): boolean;
  /** The sign-in server, built for the current request. */
  auth(): AppAuth;
}
