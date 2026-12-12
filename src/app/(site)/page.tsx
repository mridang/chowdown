import { Suspense } from 'react';

import { Dashboard } from '@/domain/views/recipes';
import { HomeLanding } from '@/domain/views/landing';
import { PageSkeleton } from '@/domain/views/site';

import { getShellUser } from '@/domain/auth/shell-user';
import { services } from '@/domain/services';
import type { ShellUser } from '@/domain/auth/shell-user';
import type { ReactElement } from 'react';
import type { Metadata } from 'next';

/**
 * The same address serves two pages: the landing page for visitors, which
 * search engines may index, and the dashboard for someone signed in, which they
 * may not. (A crawler is never signed in, but the tag should still be right.)
 * The title, description and social card come from the root layout.
 */
export async function generateMetadata(): Promise<Metadata> {
  const signedIn = (await getShellUser()) !== null;
  return signedIn
    ? { robots: { index: false, follow: false } }
    : { robots: { index: true, follow: true }, alternates: { canonical: '/' } };
}

/** The dashboard's data, read once the placeholder is already on its way to the browser. */
async function SignedInHome({
  user,
}: Readonly<{ user: ShellUser }>): Promise<ReactElement> {
  return (
    <Dashboard
      user={user}
      collection={await services().workflows.loadCollection.run()}
    />
  );
}

/**
 * The home page: a welcome and a way back into the recipes for someone signed
 * in, the pitch and a sign-in button for everyone else.
 */
export default async function Home({
  searchParams,
}: Readonly<{
  searchParams: Promise<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >;
}>): Promise<ReactElement> {
  const user = await getShellUser();
  if (user) {
    // The dashboard reads the person's recipes, so it streams in behind a
    // placeholder. The landing page below needs no data and must be in the
    // first HTML as it is.
    return (
      <Suspense fallback={<PageSkeleton />}>
        <SignedInHome user={user} />
      </Suspense>
    );
  }
  // `?error=auth` is where a failed Google sign-in lands.
  const params = await searchParams;
  const signInFailed = params['error'] === 'auth';
  return <HomeLanding signInFailed={signInFailed} />;
}
