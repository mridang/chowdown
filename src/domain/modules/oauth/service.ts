/**
 * @packageDocumentation
 *
 * The rules of the OAuth server that belong to this app, as small stateless
 * classes: which scopes exist and what a call needs, how a connecting app is
 * described to the person approving it, the discovery documents and challenge,
 * the security log, and when the background clean-up runs. Better Auth runs the
 * protocol; these decide what it is configured and asked with.
 */

import { parseUrl } from '@/utils/url';
import {
  AUTHORIZATION_SERVER_PATH,
  MAX_DISPLAY_NAME_LENGTH,
  MCP_PATH,
  PURGE_PROBABILITY,
  RESOURCE_METADATA_PATH,
  RESOURCE_NAME,
  SCOPE_OFFLINE_ACCESS,
  SCOPE_READ,
  SCOPE_TEXT,
  SCOPE_WRITE,
  SUPPORTED_SCOPES,
  WARNING_EVENTS,
} from './model';
import type {
  ChallengeOptions,
  ClientIdentity,
  ProtectedResourceMetadata,
  Scope,
  ScopedMessage,
  SecurityEvent,
  SecurityFields,
  Sweeps,
} from './model';
import type { ToolScopes } from './ports';

const WHITESPACE_RUN = /\s+/u;

/**
 * Characters with no business in a name: controls (`Cc`), formatting such as
 * bidi overrides and isolates, zero-width spaces and joiners, the BOM and tag
 * characters (`Cf`), surrogates and private-use or unassigned code points. They
 * are invisible or reorder the text around them, which is how a name is made to
 * read as something it is not.
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu;

const segmenter = new Intl.Segmenter();

/**
 * A path without its trailing slashes.
 *
 * @param path - the path
 */
const withoutTrailingSlashes = (path: string): string =>
  path.endsWith('/') ? withoutTrailingSlashes(path.slice(0, -1)) : path;

/**
 * The scopes an assistant can hold on a user's data, and which MCP calls need
 * which. Two scopes keep consent simple and let a connector be read-only: one
 * that only reads and one that also changes things. Write implies read.
 */
export class ScopePolicy {
  /**
   * Whether a string names a scope this app offers.
   *
   * @param scope - the string to test
   */
  isSupported(scope: string): scope is Scope {
    return (SUPPORTED_SCOPES as readonly string[]).includes(scope);
  }

  /**
   * Turn a request's space-separated `scope` into the scopes to grant. No scope
   * asked for means everything we support; asking only for scopes we don't know
   * yields an empty list, which the caller reports as `invalid_scope`. Unknown
   * scopes mixed with known ones are dropped rather than failing the request,
   * and `offline_access` is ignored, so asking for it alone is the same as
   * asking for nothing.
   *
   * @param requested - the `scope` parameter as sent
   */
  normalise(requested: string | undefined | null): readonly Scope[] {
    const asked = (requested ?? '')
      .split(WHITESPACE_RUN)
      .filter((scope) => scope !== '' && scope !== SCOPE_OFFLINE_ACCESS);
    if (asked.length === 0) {
      return [...SUPPORTED_SCOPES];
    }
    return SUPPORTED_SCOPES.filter((s) => asked.includes(s));
  }

  /**
   * Whether the granted scopes cover `needed` (write covers read).
   *
   * @param granted - the scopes the token holds
   * @param needed - the scope the call needs
   */
  has(granted: readonly string[], needed: string): boolean {
    if (granted.includes(needed)) {
      return true;
    }
    return needed === SCOPE_READ && granted.includes(SCOPE_WRITE);
  }

  /**
   * The scope one MCP tool needs, taken from what the tool says about its own
   * effects. A name no tool has needs the write scope, so an unknown call is
   * refused rather than let through on a read-only grant.
   *
   * @param name - the name an assistant called, which is untrusted
   * @param tools - what the MCP endpoint knows about its tools
   */
  forTool(name: string, tools: ToolScopes): Scope {
    return tools.scopeOf(name) === SCOPE_READ ? SCOPE_READ : SCOPE_WRITE;
  }

  /**
   * The scope a JSON-RPC message needs. Calling a tool needs that tool's scope;
   * every other method (handshake, listing tools, reading UI resources) only
   * needs a valid token, which means at least read. A call without a usable
   * name counts as a write.
   *
   * @param message - the parsed message
   * @param tools - what the MCP endpoint knows about its tools
   */
  forMessage(message: ScopedMessage, tools: ToolScopes): Scope {
    if (message.method === 'tools/call') {
      const name = message.params?.['name'];
      return typeof name === 'string' ? this.forTool(name, tools) : SCOPE_WRITE;
    }
    return SCOPE_READ;
  }
}

/**
 * How a connecting app is described to the person who has to approve it. The
 * approval screen is the only defence against a look-alike app asking for a
 * token that can change their data, so everything an app says about itself is
 * cleaned before it is shown, and what we know for sure (the domain its
 * `client_id` lives on) is shown next to what it merely claims (its name).
 * Nothing here renders HTML: the answers are plain text, and React escapes it.
 */
export class ClientDescriber {
  /**
   * Clean a name a client gave for itself so it is safe to show: Unicode
   * normalised (NFKC, so full-width and ligature look-alikes become the plain
   * letters), invisible and direction-changing characters removed, runs of
   * whitespace collapsed to one space, trimmed, and cut to `maxLength`
   * characters (whole characters, never half of an emoji).
   *
   * @param raw - what the client sent, which may not be text
   * @param fallback - what to show when nothing usable is left
   * @param maxLength - the most characters to keep
   */
  sanitiseName(
    raw: unknown,
    fallback: string,
    maxLength: number = MAX_DISPLAY_NAME_LENGTH,
  ): string {
    if (typeof raw !== 'string') {
      return fallback;
    }
    const cleaned = raw
      .normalize('NFKC')
      .replaceAll(/\s+/gu, ' ')
      .replaceAll(INVISIBLE, '')
      .trim();
    const capped = [...segmenter.segment(cleaned)]
      .slice(0, maxLength)
      .map((part) => part.segment)
      .join('')
      .trim();
    return capped || fallback;
  }

  /**
   * Who an app is, from its client id: the domain when the id is an https
   * metadata-document URL, otherwise unverified.
   *
   * @param client - the client's id, and whether it is a metadata-document URL
   */
  identify(
    client: Readonly<{ clientId: string; kind: 'cimd' | 'dcr' }>,
  ): ClientIdentity {
    const url = client.kind === 'cimd' ? parseUrl(client.clientId) : undefined;
    return url ? { kind: 'domain', domain: url.host } : { kind: 'unverified' };
  }

  /**
   * The plain-words description of each requested scope; an unknown scope is
   * shown as it is.
   *
   * @param scopes - the scopes the app asked for
   */
  describeScopes(scopes: readonly string[]): readonly string[] {
    return scopes.map((scope) => SCOPE_TEXT[scope] ?? scope);
  }
}

/**
 * The documents that let an assistant discover how to sign in, and the
 * `WWW-Authenticate` challenge that points it at them. This app is both the
 * resource server and its own authorization server, so every address here is
 * built on the same origin.
 */
export class ResourceMetadata {
  /**
   * The canonical URI of the MCP server: the `resource` in tokens and requests.
   *
   * @param origin - the site's origin
   */
  resourceUri(origin: string): string {
    return `${origin}${MCP_PATH}`;
  }

  /**
   * The authorization server's issuer identifier: the address Better Auth puts
   * in its metadata and in the `iss` of every redirect, so the two must match.
   *
   * @param origin - the site's origin
   */
  issuerOf(origin: string): string {
    return `${origin}${AUTHORIZATION_SERVER_PATH}`;
  }

  /**
   * Whether a client-supplied `resource` names this MCP server. The value is
   * read as a URL, so an upper-case scheme or host is the same address, as the
   * MCP spec asks; trailing slashes are tolerated. A query or fragment means it
   * is some other resource (RFC 8707 forbids fragments).
   *
   * @param value - the `resource` the client sent
   * @param origin - the site's origin
   */
  isOurResource(value: string, origin: string): boolean {
    const given = parseUrl(value);
    const ours = parseUrl(this.resourceUri(origin));
    if (given === undefined || ours === undefined) {
      return false;
    }
    return (
      !given.search &&
      !given.hash &&
      given.origin === ours.origin &&
      withoutTrailingSlashes(given.pathname) ===
        withoutTrailingSlashes(ours.pathname)
    );
  }

  /**
   * Whether a path after `/.well-known/oauth-protected-resource` names the MCP
   * endpoint: nothing (the bare form) or the MCP endpoint's own path. RFC 9728
   * section 3.3 says the document's `resource` must match the URL it was
   * derived from, so any other path has no document.
   *
   * @param segments - the optional catch-all route parameter
   */
  isProtectedResourcePath(segments: readonly string[] | undefined): boolean {
    const path = (segments ?? []).join('/');
    return path === '' || `/${path}` === MCP_PATH;
  }

  /**
   * The RFC 9728 document for the MCP endpoint.
   *
   * @param origin - the site's origin
   */
  protectedResource(origin: string): ProtectedResourceMetadata {
    return {
      resource: this.resourceUri(origin),
      authorization_servers: [this.issuerOf(origin)],
      scopes_supported: SUPPORTED_SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: RESOURCE_NAME,
    };
  }

  /**
   * The `WWW-Authenticate` value for a 401 or 403 from the MCP endpoint. It
   * carries the metadata address, so a client with no token knows where to
   * start, and the scopes needed.
   *
   * @param origin - the site's origin
   * @param options - the error and scope to name
   */
  wwwAuthenticate(
    origin: string,
    options: Readonly<ChallengeOptions> = {},
  ): string {
    const parts = [
      ...(options.error ? [`error="${options.error}"`] : []),
      `resource_metadata="${origin}${RESOURCE_METADATA_PATH}"`,
      ...(options.description
        ? [`error_description="${options.description}"`]
        : []),
      `scope="${options.scope ?? SUPPORTED_SCOPES.join(' ')}"`,
    ];
    return `Bearer ${parts.join(', ')}`;
  }
}

/**
 * Security events of the OAuth server, written as one structured line each so a
 * log search can answer "who approved what, and when did a token get reused".
 * An event carries identifiers and numbers; it never carries a token, a code,
 * a verifier, an e-mail address or any other secret. Suspicious events go out
 * as warnings, ordinary ones as information, so an alert can watch the warnings
 * alone.
 */
export class SecurityLog {
  /**
   * Write one event as a JSON line, `event` first and then its fields.
   *
   * @param event - what happened
   * @param fields - identifiers and counts to carry
   */
  record(event: SecurityEvent, fields: SecurityFields = {}): void {
    const line = JSON.stringify({ event, ...fields });
    if (WARNING_EVENTS.has(event)) {
      console.warn(line);
    } else {
      console.info(line);
    }
  }
}

/**
 * When the background clean-up of OAuth data runs. There is no scheduled job,
 * so about one token or registration request in a hundred starts a sweep after
 * it has answered, which keeps the tables from growing without a cron trigger.
 */
export class PurgeSchedule {
  /**
   * A number in [0, 1) from the platform's cryptographic random source.
   */
  unitRandom(): number {
    const [word = 0] = crypto.getRandomValues(new Uint32Array(1));
    return word / 2 ** 32;
  }

  /**
   * Whether this request should also sweep.
   *
   * @param random - a number in [0, 1), a parameter so tests need no luck
   */
  shouldPurge(random: number = this.unitRandom()): boolean {
    return random < PURGE_PROBABILITY;
  }

  /**
   * Start a clean-up for roughly one request in a hundred. `runInBackground`
   * takes the work and runs it after the response; failures there are its
   * concern.
   *
   * @param sweeps - the clean-ups to run
   * @param runInBackground - hands the work to the platform
   * @param random - a number in [0, 1), a parameter so tests need no luck
   * @returns whether a clean-up was started
   */
  sweepSometimes(
    sweeps: Readonly<Sweeps>,
    runInBackground: (work: Promise<unknown>) => void,
    random: number = this.unitRandom(),
  ): boolean {
    if (!this.shouldPurge(random)) {
      return false;
    }
    runInBackground(
      Promise.all([sweeps.purgeOAuth(), sweeps.purgeRateLimits()]),
    );
    return true;
  }
}
