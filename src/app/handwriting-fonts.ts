/**
 * @packageDocumentation
 *
 * The seven handwriting faces that people's names are set in (see
 * `domain/views/recipes/recipe/author-name.tsx`, which picks one per name). They live in
 * their own module so the root layout stays readable, and so the list of faces
 * here and the list in the component can be read side by side: the order below
 * is the order of the component's table.
 *
 * Every face is self-hosted at build time by `next/font/local`, from the files in
 * `src/app/fonts`, so no build fetches Google Fonts. Each face is two files, the
 * Latin subset and the Latin-extended subset, each loaded with the `unicode-range`
 * that Google Fonts serves for it, so a name such as "Zoë Jõgi" or "Łukasz
 * Wójcik" is drawn in the face and the browser downloads only the subset its
 * characters need. The two variables of a face are stacked in `globals.css`, so
 * the Latin-extended file is tried after the Latin one and before `cursive`.
 * None is preloaded: a preload would put the font file in the head of every
 * page, while the browser only downloads a `@font-face` file once something on
 * the page actually uses it. `swap`, not `optional`: a handwriting face that
 * never shows on a first visit defeats its purpose, and a name is one short
 * line, so the swap moves little. Automatic fallback metrics are off, because a
 * fallback font between the two subsets would catch the Latin-extended letters
 * before their own file arrives.
 */

import localFont from 'next/font/local';

/** Casual, slanted marker script. A variable face, so its weight can be raised. */
const caveatLatin = localFont({
  src: './fonts/caveat-latin-wght-normal.woff2',
  variable: '--font-hand-caveat-face',
  weight: '400 700',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Caveat. */
const caveatExtension = localFont({
  src: './fonts/caveat-latin-ext-wght-normal.woff2',
  variable: '--font-hand-caveat-face-ext',
  weight: '400 700',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Upright, rounded pen print; the most legible of the seven. */
const kalamLatin = localFont({
  src: './fonts/kalam-latin-400-normal.woff2',
  variable: '--font-hand-kalam-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Kalam. */
const kalamExtension = localFont({
  src: './fonts/kalam-latin-ext-400-normal.woff2',
  variable: '--font-hand-kalam-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Neat, thin, upright pencil print. */
const shadowsLatin = localFont({
  src: './fonts/shadows-into-light-latin-400-normal.woff2',
  variable: '--font-hand-shadows-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Shadows Into Light. */
const shadowsExtension = localFont({
  src: './fonts/shadows-into-light-latin-ext-400-normal.woff2',
  variable: '--font-hand-shadows-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Tall, loopy and airy: a quick pen note. */
const rainbowLatin = localFont({
  src: './fonts/over-the-rainbow-latin-400-normal.woff2',
  variable: '--font-hand-rainbow-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Over the Rainbow. */
const rainbowExtension = localFont({
  src: './fonts/over-the-rainbow-latin-ext-400-normal.woff2',
  variable: '--font-hand-rainbow-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Round, friendly felt-tip. */
const indieLatin = localFont({
  src: './fonts/indie-flower-latin-400-normal.woff2',
  variable: '--font-hand-indie-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Indie Flower. */
const indieExtension = localFont({
  src: './fonts/indie-flower-latin-ext-400-normal.woff2',
  variable: '--font-hand-indie-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Condensed, confident brush lettering. */
const handrawnLatin = localFont({
  src: './fonts/delicious-handrawn-latin-400-normal.woff2',
  variable: '--font-hand-handrawn-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of Delicious Handrawn. */
const handrawnExtension = localFont({
  src: './fonts/delicious-handrawn-latin-ext-400-normal.woff2',
  variable: '--font-hand-handrawn-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/** Joined-up fountain-pen cursive, the most formal of the seven. */
const auroreLatin = localFont({
  src: './fonts/la-belle-aurore-latin-400-normal.woff2',
  variable: '--font-hand-aurore-face',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
});

/** The Latin-extended subset of La Belle Aurore. */
const auroreExtension = localFont({
  src: './fonts/la-belle-aurore-latin-ext-400-normal.woff2',
  variable: '--font-hand-aurore-face-ext',
  weight: '400',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
});

/**
 * The class list that defines every `--font-hand-*-face` variable, Latin and
 * Latin-extended alike; it goes on `<html>` once, and `globals.css` stacks each
 * face's two variables into a `font-hand-*` utility. Defining a variable downloads
 * nothing, so having all of them on the root costs nothing on a page that uses none.
 */
export const HANDWRITING_VARIABLES: string = [
  caveatLatin,
  caveatExtension,
  kalamLatin,
  kalamExtension,
  shadowsLatin,
  shadowsExtension,
  rainbowLatin,
  rainbowExtension,
  indieLatin,
  indieExtension,
  handrawnLatin,
  handrawnExtension,
  auroreLatin,
  auroreExtension,
]
  .map((face) => face.variable)
  .join(' ');
