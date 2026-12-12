import Link from 'next/link';

import { BRAND_NAME, BRAND_TAGLINE } from '@/app/_brand';
import { cn } from '@/lib/ui';
import { PanIcon } from './icons';
import type { ComponentProps, ReactElement } from 'react';

/**
 * The app's mark: a frying pan, drawn as an outline. It illustrates the
 * not-found and error pages; size it with a class (`size-14`).
 */
export function BrandMark(
  props: Readonly<Pick<ComponentProps<'svg'>, 'className'>>,
): ReactElement {
  return (
    <PanIcon className={cn('text-flame', props.className)} strokeWidth={1.25} />
  );
}

/**
 * The wordmark: a heavy heading face, with a small descriptor
 * beneath, linking home. Used in the site header and, scaled up, the footer.
 */
export function Logo(
  props: Readonly<Pick<ComponentProps<'a'>, 'className'>>,
): ReactElement {
  return (
    <Link
      href="/"
      className={cn('inline-block leading-none text-ink', props.className)}
    >
      <span className="block font-display text-[1.7rem] font-bold tracking-tight">
        {BRAND_NAME}
      </span>
      <span className="mt-1 block text-[10px] font-semibold tracking-[0.24em] uppercase">
        {BRAND_TAGLINE}
      </span>
    </Link>
  );
}
