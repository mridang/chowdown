import { describe, expect, it, jest } from '@jest/globals';

/** The options a face was loaded with, the ones the tests read. */
interface LoaderOptions {
  readonly variable: string;
  readonly display?: string;
  readonly preload?: boolean;
  readonly adjustFontFallback?: boolean;
  readonly declarations?: readonly {
    readonly prop: string;
    readonly value: string;
  }[];
}

/** The loader options of every face, by the CSS variable each one defines. */
const asked = new Map<string, LoaderOptions>();

// next/font only works inside the Next compiler, so the loader here just
// records its options and hands back the class `next/font` would have made.
const loader = (options: LoaderOptions) => {
  asked.set(options.variable, options);
  return { variable: `var-class${options.variable}` };
};
jest.unstable_mockModule('next/font/local', () => ({ default: loader }));

const { HANDWRITING_VARIABLES } = await import('@/app/handwriting-fonts');

/** The unicode-range that Google Fonts gives the Latin subset. */
const LATIN_RANGE =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

/** The unicode-range that Google Fonts gives the Latin-extended subset. */
const LATIN_EXT_RANGE =
  'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';

/** The range a loader's `declarations` gives its `@font-face`. */
const rangeOf = (options: LoaderOptions | undefined) =>
  options?.declarations?.find((d) => d.prop === 'unicode-range')?.value;

/** The faces, by name, in the order the component indexes them. */
const FACES = [
  'caveat',
  'kalam',
  'shadows',
  'rainbow',
  'indie',
  'handrawn',
  'aurore',
];

describe('the handwriting faces', () => {
  it('are fourteen loaders, a Latin and a Latin-extended file for each of the seven', () => {
    expect(asked.size).toBe(14);
  });

  it.each(FACES)('load %s in its Latin and Latin-extended subsets', (face) => {
    expect(rangeOf(asked.get(`--font-hand-${face}-face`))).toBe(LATIN_RANGE);
    expect(rangeOf(asked.get(`--font-hand-${face}-face-ext`))).toBe(
      LATIN_EXT_RANGE,
    );
  });

  it.each([...asked.values()])(
    'swap in when they arrive, rather than never showing on a first visit (%j)',
    (options) => {
      expect(options.display).toBe('swap');
    },
  );

  it.each([...asked.values()])(
    'are not preloaded, so a page fetches only the face its name uses (%j)',
    (options) => {
      expect(options.preload).toBe(false);
    },
  );

  it.each([...asked.values()])(
    'have no automatic fallback between the two subsets (%j)',
    (options) => {
      expect(options.adjustFontFallback).toBe(false);
    },
  );

  it('are all defined on the page, Latin then Latin-extended for each face', () => {
    expect(HANDWRITING_VARIABLES.split(' ')).toEqual(
      FACES.flatMap((face) => [
        `var-class--font-hand-${face}-face`,
        `var-class--font-hand-${face}-face-ext`,
      ]),
    );
  });
});
