/**
 * @packageDocumentation
 *
 * What the site calls itself and where it lives, in one place for the page
 * metadata, the structured data and outbound fetches (see `safe-fetch.ts`).
 * The first four constants are the same in every app. The structured-data ones
 * (category, requirements and features) are each app's own value. The rest
 * belong to this app.
 */

/** The name of the site, as it appears in titles and structured data. */
export const SITE_NAME = 'Chowdown';
/** The site's public address, with no trailing slash. */
export const SITE_URL = 'https://chowdown.apps.mrida.ng';

/** The site's default page title. */
export const SITE_TITLE =
  'Chowdown: your recipes, kept in your own Google Drive';
/** The site's default description, for page metadata and structured data. */
export const SITE_DESCRIPTION =
  'Keep every recipe as a plain text file in your own Google Drive, then ' +
  'search, scale and cook from them, and ask your AI assistant what to make.';

/** The schema.org application category of the app, for the structured data. */
export const SITE_APPLICATION_CATEGORY = 'LifestyleApplication';
/** What a visitor needs to use the app, for the structured data. */
export const SITE_REQUIREMENTS =
  'Requires a modern web browser and a Google account';
/** What the app does, one short sentence each, for the structured data. */
export const SITE_FEATURES: readonly string[] = [
  'Recipes kept as plain Cooklang text files in your own Google Drive',
  'Search, filter and scale recipes, and switch between metric and US units',
  'Cook mode with one step at a time',
  'Connect ChatGPT, Claude or any MCP assistant to your recipes',
];

/** The address assistants connect to (the connect page and the home page's call to action). */
export const MCP_URL = `${SITE_URL}/mcp`;

/**
 * Where to report a security problem. It is published in `security.txt` and in
 * the plain-text disclosure policy (`public/security-policy.txt`), which the
 * `Policy:` field of `security.txt` points at.
 */
export const SECURITY_CONTACT = 'mailto:mridang.agarwalla@gmail.com';

/**
 * The disclosure policy a researcher is sent to by `security.txt` (RFC 9116
 * section 2.5.7 asks for a page that says how reports are handled).
 */
export const SECURITY_POLICY_URL = `${SITE_URL}/security-policy.txt`;

/**
 * When this site's Global Privacy Control statement (`/.well-known/gpc.json`)
 * was last reviewed, as an ISO date. Move it forward only when the claim is
 * re-checked: nothing here sells or shares personal data.
 */
export const GPC_LAST_UPDATE = '2026-10-19';

/** Where the source code lives. */
export const SOURCE_URL = 'https://github.com/mridang/chowdown';
/** Where people write to about their data or these terms. */
export const CONTACT_EMAIL = 'mridang.agarwalla@gmail.com';
/** The day the privacy policy last changed, for the page and the sitemap. */
export const PRIVACY_LAST_UPDATED = '2026-10-19';
/** The day the terms of service last changed, for the page and the sitemap. */
export const TERMS_LAST_UPDATED = '2026-11-01';
