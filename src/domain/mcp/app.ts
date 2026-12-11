/**
 * @packageDocumentation
 *
 * What this app's connector has of its own, read by the shared OAuth and MCP
 * code (`lib/oauth/`, `lib/mcp/`): the names of its two scopes and what they
 * allow in words, which tools only read, the name its protected resource goes
 * by, which scopes it offers and what its own failures mean. Everything in
 * those libraries is the same in every app.
 *
 * What a single tool forgives or advertises is not here: a tool carries that
 * itself, in `tools/<tool>.ts`.
 */

import { DriveNotConnectedError } from '@/domain/modules/drive/access';
import { SITE_URL } from '@/domain/pure/site';

export {
  READ_ONLY_TEXT,
  RESOURCE_NAME,
  SCOPE_READ,
  SCOPE_TEXT,
  SCOPE_WRITE,
  SUPPORTED_SCOPES,
} from '@/domain/modules/oauth';

/**
 * The failures of this app's own making that an assistant can act on, as the
 * words to tell it, or undefined when the failure is not one of them and should
 * be handled as a backend failure or thrown.
 *
 * It lives here rather than in the call path because what can go wrong is the
 * app's own business: every app's `tool-calls.ts` is the same file.
 */
export function explainFailure(error: unknown): string | undefined {
  return error instanceof DriveNotConnectedError
    ? `Google Drive isn't connected to Chowdown yet, so there are no recipes to reach. Ask the user to open ${SITE_URL}/app, choose "Connect Google Drive", and then try again.`
    : undefined;
}
