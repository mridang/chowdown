import { MAIN_MIN_HEIGHT_CLASS } from './header-height';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import { SkipLink } from './skip-link';
import type { ComponentProps, ReactElement, ReactNode } from 'react';

/**
 * The frame shared by every page: skip link, header, content and footer. The
 * layout reads the signed-in person and passes them in, so this view stays free
 * of the session code, which a client component that imports the views must not
 * pull in.
 */
export function SiteShell({
  user,
  children,
}: Readonly<{
  user: ComponentProps<typeof SiteHeader>['user'];
  children: ReactNode;
}>): ReactElement {
  return (
    <>
      <SkipLink />
      <SiteHeader user={user} />
      {/*
        The content area is at least as tall as the screen below the header, so
        the footer always starts below the fold. Pages swap a loading skeleton
        for their real content, and the two differ in height: without this the
        footer, which is huge, would jump up or down in view at every swap.
      */}
      <main id="main" className={`${MAIN_MIN_HEIGHT_CLASS} flex-1`}>
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
