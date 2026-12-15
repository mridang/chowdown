/**
 * @packageDocumentation
 *
 * The typefaces and the page frame's own classes: what the root layout puts on
 * `<html>` and `<body>`. Per app, with the same export names in every app, so
 * the layout itself is shared.
 */

import localFont from 'next/font/local';

import { HANDWRITING_VARIABLES } from '@/app/handwriting-fonts';

/**
 * Body face. `optional` means a slow first load shows the (metrics-matched)
 * system font instead of swapping to Inter mid-read, which keeps paragraphs from
 * repainting late; the font is cached for every page after the first.
 */
const sans = localFont({
  src: './fonts/inter-latin-wght-normal.woff2',
  variable: '--font-sans-face',
  weight: '100 900',
  display: 'optional',
  preload: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** Display face for headings: a heavy, friendly grotesque. */
const display = localFont({
  src: './fonts/bricolage-grotesque-latin-wght-normal.woff2',
  variable: '--font-display-face',
  weight: '200 800',
  display: 'optional',
  preload: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The classes of `<html>`: the font variables, and the base type setting. */
export const HTML_CLASS = `${sans.variable} ${display.variable} ${HANDWRITING_VARIABLES} h-full antialiased`;

/** The classes of `<body>`: a column that fills the screen, in the page colours and body face. */
export const BODY_CLASS =
  'flex min-h-full flex-col bg-paper font-sans text-ink';

/** Extra attributes for `<html>`, such as the one a theme switcher sets. */
export const HTML_ATTRIBUTES: Readonly<Record<string, string>> = {};
