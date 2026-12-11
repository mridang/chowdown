import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { getShellUser } from '@/domain/auth/shell-user';
import { SiteShell } from '@/domain/site/views';
import type { ReactElement, ReactNode } from 'react';

/**
 * Every public and signed-in page shares the same header and footer. The layout
 * reads who is signed in for that header. The search state some pages keep in
 * the address (`nuqs`) is wired here rather than in the root layout, which is
 * the same in every app.
 */
export default async function SiteLayout({
  children,
}: Readonly<{ children: ReactNode }>): Promise<ReactElement> {
  const user = await getShellUser();
  return (
    <NuqsAdapter>
      <SiteShell user={user}>{children}</SiteShell>
    </NuqsAdapter>
  );
}
