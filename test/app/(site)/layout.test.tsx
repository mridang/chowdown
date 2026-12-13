import { describe, expect, it, jest } from '@jest/globals';
import { html } from '../../helpers/render';
import type { ReactNode } from 'react';

const DIV_DATA_TESTID =
  /^<div data-testid="nuqs">.*<p>The page\.<\/p>.*<\/div>$/u;

jest.unstable_mockModule('nuqs/adapters/next/app', () => ({
  NuqsAdapter: ({ children }: { readonly children: ReactNode }) => (
    <div data-testid="nuqs">{children}</div>
  ),
}));

// eslint-disable-next-line tslop/no-module-mocking -- @/app/_auth/shell-user reads the request's headers, which exist only inside a Next request
jest.unstable_mockModule('@/app/_auth/shell-user', () => ({
  getShellUser: async () => null,
}));

const { default: SiteLayout } = await import('@/app/(site)/layout');

const out = html(
  await SiteLayout({
    children: <p>The page.</p>,
  }),
);

describe('SiteLayout', () => {
  it('draws every page inside the shared header and footer', () => {
    expect(out).toContain('<p>The page.</p>');
  });

  it('keeps the search state in the address for the pages inside it', () => {
    expect(out).toMatch(DIV_DATA_TESTID);
  });
});
