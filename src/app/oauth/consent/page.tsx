/**
 * @packageDocumentation
 *
 * The screen an assistant sends people to when they connect it: who is asking,
 * what it may do, and Approve or Cancel. Signing in first, if needed, returns
 * here. The decision is posted to `/oauth/decision`, which checks everything
 * again. A request the OAuth server does not recognise is shown here as one
 * that has expired, and never sent on to the app.
 */

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { CheckIcon } from '@/components/icons';
import { CenteredCard } from '@/components/site/centered-card';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Eyebrow, Heading } from '@/components/ui/layout';
import { getCurrentUser } from '@/domain/session/auth/current-user';
import { appAuth } from '@/domain/auth/better-auth';
import {
  NEUTRAL_CLIENT_NAME,
  SCOPE_WRITE,
  clientIdentity,
  describeScopes,
  sanitiseDisplayName,
} from '@/domain/oauth';
import { BRAND_NAME } from '@/app/_brand';
import { READ_ONLY_TEXT } from '@/domain/mcp/app';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';

export const dynamic = 'force-dynamic';

/** The tab title of the approval screen. */
export const metadata: Metadata = { title: 'Connect an app' };

/** The screen for a request the OAuth server does not know, or that has expired. */
function Expired(): ReactElement {
  return (
    <CenteredCard>
      <Eyebrow>Connect an app</Eyebrow>
      <Heading as="h1" variant="h3" className="mt-2">
        Can&apos;t connect this app
      </Heading>
      <p className="mt-3 leading-relaxed text-muted">
        The request is missing or has expired. Start again from the app.
      </p>
    </CenteredCard>
  );
}

/**
 * The approval screen. The client is read from the OAuth server, not from the
 * query string, so a name in the address is never shown.
 *
 * @param props - the search parameters of the authorization request
 * @returns the page
 */
export default async function ConsentPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >;
}>): Promise<ReactElement> {
  const raw = await searchParams;
  const query = new URLSearchParams(
    Object.entries(raw).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value]] : [],
    ),
  );
  const user = await getCurrentUser();
  if (!user) {
    const here = `/oauth/consent?${query}`;
    redirect(`/auth/login?returnTo=${encodeURIComponent(here)}`);
  }
  const clientId = query.get('client_id');
  const client = clientId
    ? await appAuth()
        .api.getOAuthClientPublic({
          query: { client_id: clientId },
          headers: await headers(),
        })
        .catch(() => null)
    : null;
  if (!clientId || !client) {
    return <Expired />;
  }
  const scopes = (query.get('scope') ?? '').split(' ').filter(Boolean);
  const name = sanitiseDisplayName(
    client.client_name ?? NEUTRAL_CLIENT_NAME,
    NEUTRAL_CLIENT_NAME,
  );
  const identity = clientIdentity({
    clientId,
    kind: clientId.startsWith('https://') ? 'cimd' : 'dcr',
  });
  const writes = scopes.includes(SCOPE_WRITE);
  return (
    <CenteredCard>
      <Eyebrow>Connect an app</Eyebrow>
      <Heading as="h1" variant="h3" className="mt-2 wrap-break-word">
        Connect <span className="text-accent">{name}</span> to {BRAND_NAME}?
      </Heading>
      <p className="mt-3 text-muted">
        {identity.kind === 'domain' ? (
          <>
            Published by{' '}
            <span className="font-semibold">{identity.domain}</span>. Check that
            this is the site you expect.
          </>
        ) : (
          <>
            <span className="font-semibold">Unverified app.</span> It registered
            itself without any check, so the name above is only what it calls
            itself.
          </>
        )}
      </p>
      <p className="mt-3 text-muted">
        Signed in as <span className="font-medium">{user.email}</span>. This app
        will be able to:
      </p>
      <ul className="mt-4 flex flex-col gap-3">
        {describeScopes(scopes).map((text) => (
          <li key={text} className="flex items-start gap-3">
            <CheckIcon size="md" className="mt-0.5 shrink-0 text-success" />
            <span className="leading-relaxed">{text}</span>
          </li>
        ))}
      </ul>
      <Callout className="mt-5">
        Only approve apps you trust. You can disconnect it any time from{' '}
        {BRAND_NAME}.
      </Callout>
      <form
        action="/oauth/decision"
        method="post"
        aria-label={`Approve or cancel connecting ${name}`}
        className="mt-6"
      >
        <input type="hidden" name="oauth_query" value={query.toString()} />
        <input type="hidden" name="scope" value={scopes.join(' ')} />
        {writes ? (
          <fieldset className="mb-6">
            <legend className="text-sm font-semibold">How much to allow</legend>
            <div className="mt-2 flex flex-col gap-2">
              <label className="flex items-start gap-3">
                <input
                  type="radio"
                  name="access"
                  value="write"
                  aria-label="Everything it asked for"
                  defaultChecked
                  className="focus-ring mt-1"
                />
                <span className="leading-relaxed">
                  <span className="font-medium">Everything it asked for</span>,
                  as listed above
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="radio"
                  name="access"
                  value="read"
                  aria-label="Read only"
                  className="focus-ring mt-1"
                />
                <span className="leading-relaxed">
                  <span className="font-medium">Read only</span>:{' '}
                  {READ_ONLY_TEXT}, but change nothing
                </span>
              </label>
            </div>
          </fieldset>
        ) : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            type="submit"
            name="decision"
            value="deny"
            variant="outline"
            size="lg"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            name="decision"
            value="approve"
            variant="primary"
            size="lg"
          >
            Approve
          </Button>
        </div>
      </form>
    </CenteredCard>
  );
}
