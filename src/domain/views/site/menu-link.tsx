import Link from 'next/link';

import { POPOVER_ITEM } from '@/lib/ui';
import { DriveIcon, HeartIcon, PlusIcon, SearchIcon } from './icons';

import { NEW_TAB } from './drive-link';
import type { ReactElement } from 'react';
import type { NavIcon, NavLink } from './nav-links';

/** Paths the server answers rather than the app's router, so they need a plain anchor. */
function isServerHref(href: string): boolean {
  return href.startsWith('/api/') || href.startsWith('/auth/');
}

/** The picture for each kind of menu link; the Drive one is the colour logo. */
const ICONS: Readonly<Record<NavIcon, ReactElement>> = {
  recipes: <SearchIcon size="menu" className="text-subtle" />,
  favourites: <HeartIcon size="menu" className="text-subtle" />,
  add: <PlusIcon size="menu" className="text-subtle" />,
  drive: <DriveIcon size="menu" />,
};

/**
 * One row of a popover menu (the phone menu and the account menu): a link
 * inside the app, to one of our API routes (a plain `<a>`, because those
 * redirect to other sites), or out to another site, which opens in a new tab
 * and says so to screen readers.
 */
export function MenuLink({
  label,
  href,
  icon,
  external,
}: NavLink): ReactElement {
  const content = (
    <>
      {icon ? ICONS[icon] : null}
      {label}
      {external ? <span className="sr-only"> (opens in a new tab)</span> : null}
    </>
  );
  if (external) {
    return (
      <a href={href} {...NEW_TAB} className={POPOVER_ITEM}>
        {content}
      </a>
    );
  }
  return isServerHref(href) ? (
    <a href={href} className={POPOVER_ITEM}>
      {content}
    </a>
  ) : (
    <Link href={href} className={POPOVER_ITEM}>
      {content}
    </Link>
  );
}
