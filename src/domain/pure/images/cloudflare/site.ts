/**
 * @packageDocumentation
 *
 * What differs from one app to the next in the shared image proxy
 * (`address.ts`, `proxy.ts`, `service.ts`, `src/app/img/route.ts`): where
 * pictures can come from and the widths they are offered at. The code that
 * decides who is allowed to ask lives in `access.ts`. Everything else is the same in
 * every app.
 */

/**
 * The hosts the proxy fetches pictures from, or null for any public host. An
 * app that takes pictures from arbitrary websites also checks a signature in
 * `access.ts`, so the proxy is not open to anyone.
 */
export const ALLOWED_HOSTS: readonly string[] | null = null;

/** The widths in pixels that a page can ask for. Any other width snaps up to the nearest one. */
export const ALLOWED_WIDTHS: readonly number[] = [320, 480, 640, 960, 1280];

/** The width used when a request does not name a usable one. */
export const DEFAULT_WIDTH = 640;
