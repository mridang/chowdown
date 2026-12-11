/**
 * @packageDocumentation
 *
 * What the identity module needs from outside, as small interfaces it declares
 * itself. The composition root builds an object that satisfies each one.
 */

import type { AppAuth } from './better-auth';

/** The platform pieces that identify the request being served. */
export interface RequestPlatform {
  /** The headers of the request being served (Next.js `headers()`). */
  headers(): Promise<Headers>;
  /** Whether the session secret is set, so a session can be read at all. */
  sessionConfigured(): boolean;
  /** The sign-in server, built for the current request. */
  auth(): AppAuth;
}

/** How the OAuth module names a connected app and records what happened to it. */
export interface ConnectionNaming {
  /**
   * The domain that published the app, or null for one that registered itself
   * unverified.
   * @param clientId - the app's client id
   */
  domainOf(clientId: string): string | null;
  /**
   * An app's name cleaned for showing, or a neutral name when it has none.
   * @param raw - the stored name, which is untrusted
   */
  displayName(raw: unknown): string;
  /**
   * Record that a person disconnected an app.
   * @param fields - what the log line carries
   */
  revoked(fields: Readonly<Record<string, string | number>>): void;
}
