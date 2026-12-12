/**
 * @packageDocumentation
 *
 * Cooklang parsing, kept apart from React so it can be unit-tested without a
 * DOM. It wraps `@cooklang/cooklang-ts` and turns the parser's output into a
 * flat, presentation-ready shape for the recipe view. Every export is a pure
 * function with no side effects.
 */

import { Recipe } from '@cooklang/cooklang-ts';

import {
  leadingUnit,
  parseIngredientLine,
} from '@/domain/pure/cooklang/ingredient-line';

const COOK = /\.cook$/iu;
const LINE_BREAK = /\r?\n/u;
const BRACES = /[{}]/u;
const ZA = /[A-Za-z]/u;
const START_SPACE_SLASH_ESC_STAR = /^[\s/\-•*]+/u;

/** A measured thing: an ingredient, a piece of cookware, or a timer. */
interface RawQuantity {
  readonly name?: string;
  readonly quantity?: string | number;
  readonly units?: string;
}

/** One token inside a step, as emitted by the parser. */
type RawStepItem =
  | { readonly type: 'text'; readonly value: string }
  | ({ readonly type: 'ingredient' } & RawQuantity)
  | ({ readonly type: 'cookware' } & RawQuantity)
  | ({ readonly type: 'timer' } & RawQuantity);

/** Structural view of a parsed `Recipe`, decoupled from the lib's types. */
interface RawRecipe {
  readonly metadata?: Readonly<Record<string, string>>;
  readonly ingredients?: readonly RawQuantity[];
  readonly cookwares?: readonly RawQuantity[];
  readonly steps?: readonly (readonly RawStepItem[])[];
}

/** One line in the ingredients panel: a name and the amount to show beside it. */
export interface ParsedIngredient {
  /** The ingredient name, such as `plain flour`. */
  readonly name: string;
  /** The amount as a label, such as `200 g`, or an empty string when there is none. */
  readonly quantity: string;
}

/**
 * One piece of a method step, ready to render. Text is shown as it is. The
 * other kinds are shown as a highlighted name, a quantity or a timer label.
 */
export type StepToken =
  | {
      /** Plain text from the method. */
      readonly kind: 'text';
      /** The words to show. */
      readonly text: string;
    }
  | {
      /** An ingredient mentioned in the step. */
      readonly kind: 'ingredient';
      /** The ingredient name. */
      readonly name: string;
      /** The amount to show with it. It is empty when there is none. */
      readonly quantity: string;
    }
  | {
      /** A piece of cookware used in the step. */
      readonly kind: 'cookware';
      /** The cookware name, such as `frying pan`. */
      readonly name: string;
    }
  | {
      /** A timer set in the step. */
      readonly kind: 'timer';
      /** The duration to show, such as `10 minutes`. */
      readonly label: string;
    };

/** A fully parsed recipe, ready to render. */
export interface ParsedRecipe {
  /** The recipe title, from `>> title:` or else the file name. */
  readonly title: string;
  /** The `>> key: value` metadata pairs, in file order, without the title. */
  readonly metadata: readonly (readonly [string, string])[];
  /** The ingredients panel rows: declared ingredients first, then inline ones. */
  readonly ingredients: readonly ParsedIngredient[];
  /** The cookware names the method uses. */
  readonly cookware: readonly string[];
  /** The method, one array of tokens per step. */
  readonly steps: readonly (readonly StepToken[])[];
}

/**
 * Format a quantity and its units as one label, such as `200 g`, `2` or an
 * empty string. A quantity of `some` is dropped, so the label shows only the
 * units, if any.
 * @param item - The quantity, and optionally its units, read from the parser.
 */
export function formatQuantity(item: Readonly<RawQuantity>): string {
  const { quantity, units } = item;
  const text = String(quantity ?? '');
  const q = text === 'some' ? '' : text;
  if (q && units) {
    return `${q} ${units}`;
  }
  return q || units || '';
}

/**
 * Turn one item from a parsed step into a token for the view. A timer with no
 * quantity falls back to its name, so it still shows something.
 * @param item - One item as the parser emitted it.
 */
function toToken(item: Readonly<RawStepItem>): StepToken {
  switch (item.type) {
    case 'text': {
      return { kind: 'text', text: item.value };
    }
    case 'ingredient': {
      return {
        kind: 'ingredient',
        name: item.name ?? '',
        quantity: formatQuantity(item),
      };
    }
    case 'cookware': {
      return { kind: 'cookware', name: item.name ?? '' };
    }
    case 'timer': {
      return {
        kind: 'timer',
        label: formatQuantity(item) || (item.name ?? ''),
      };
    }
    // no default
  }
}

/** An ingredient as the panel and the steps show it: a name and a quantity label. */
type Shown = { readonly name: string; readonly quantity: string };

/** What a quantity label reads as for a parsed line: `200 g`, `1/2`, `to taste`. */
function quantityLabel(parsed: ReturnType<typeof parseIngredientLine>): string {
  return [parsed.quantity, parsed.unit].filter(Boolean).join(' ');
}

/** Whether a stored name still has an amount, a bracket or stray punctuation in it. */
const UNTIDY_NAME =
  /^[^A-Za-z]|\(|^\d|,\s*[~\d]|\s,|,\s*(?:to taste|as needed|a )/u;

/**
 * Put right an ingredient that was stored badly, which importers did before
 * `ingredient-line.ts` existed: the whole line in the name and nothing in the
 * quantity (`@Lamb stew meat, 1000 g{}`), an alternative measure left at the
 * front (`@/ 65 ml lime juice{1/4%cup}`), brackets and commas that belong to a
 * note (`@garlic cloves (, minced){2}`), or a unit left at the start of the name
 * (`@tsp of tomato paste{1}`). A name that is already tidy is returned as it is,
 * and a quantity that was stored is only replaced when the name carries a
 * fuller one with a unit. A stored quantity with no unit is replaced when the
 * name carries one: `1` with `1/2 teaspoon red chilli powder` becomes
 * `1/2 teaspoon`, not `1`. Likewise `10-12` with `ounces portobello mushroom
 * caps` becomes `10-12 ounces`, because the unit slipped into the name. The
 * files themselves are never rewritten.
 * @param item - The name and quantity as they were stored.
 */
function repaired(item: Readonly<Shown>): Shown {
  if (!UNTIDY_NAME.test(item.name) && !leadingUnit(item.name)) {
    return item;
  }
  const parsed = parseIngredientLine(
    item.name.replace(START_SPACE_SLASH_ESC_STAR, ''),
  );
  const hasUnit = ZA.test(item.quantity);
  if (item.quantity === '') {
    return { name: parsed.name, quantity: quantityLabel(parsed) };
  }
  if (!hasUnit && parsed.unit) {
    return { name: parsed.name, quantity: quantityLabel(parsed) };
  }
  const unit = leadingUnit(parsed.name);
  if (!hasUnit && unit && unit.rest !== '') {
    return { name: unit.rest, quantity: `${item.quantity} ${unit.unit}` };
  }
  return { name: parsed.name, quantity: item.quantity };
}

/**
 * Read a line that is nothing but one ingredient: `@name`, `@name{amount}` or
 * `@name{amount}(note)`. It returns the name, without the whitespace before any
 * `{`, and the raw amount, which is empty when there is no `{amount}`. The name
 * can hold characters that the Cooklang parser takes for something else (`~`
 * starts a timer, `#` cookware), which is why these lines are read here rather
 * than by the parser. Undefined for any other line.
 * @param line - One line of source, already trimmed.
 */
function ingredientLine(
  line: string,
): { readonly name: string; readonly amount: string } | undefined {
  if (!line.startsWith('@')) {
    return undefined;
  }
  const rest = line.slice(1);
  const brace = rest.search(BRACES);
  if (brace === -1) {
    return rest === ''
      ? undefined
      : { name: rest.trimEnd() || rest.charAt(0), amount: '' };
  }
  if (brace === 0 || rest.charAt(brace) === '}') {
    return undefined;
  }
  const close = rest.indexOf('}', brace + 1);
  const amount = close === -1 ? '' : rest.slice(brace + 1, close);
  if (close === -1 || amount.includes('{')) {
    return undefined;
  }
  const tail = rest.slice(close + 1);
  const end = tail.startsWith('(') ? tail.indexOf(')') : -1;
  const after =
    end !== -1 && !tail.slice(1, end).includes('(')
      ? tail.slice(end + 1)
      : tail;
  return after.trim() === ''
    ? { name: rest.slice(0, brace).trimEnd() || rest.charAt(0), amount }
    : undefined;
}

/** What an ingredient line's `{amount}` says: `200%g` is 200 g, `to taste` is itself, empty is nothing. */
function amountLabel(amount: string): string {
  const [quantity = '', unit = ''] = amount.split('%');
  return [quantity.trim(), unit.trim()].filter(Boolean).join(' ');
}

/** The ingredients a recipe declares up front, and the source without that block. */
interface Declaration {
  /** The ingredients read from the declaration block, in order. */
  readonly declared: readonly Shown[];
  /** The source with the declaration block removed, ready for the parser. */
  readonly rest: string;
}

/**
 * Take the ingredient declaration off the front of a recipe. Some importers
 * write the ingredients as a block of `@name{amount}` lines before the method.
 * The parser would read each line as a step, so the method would open with the
 * ingredients all over again. A leading run of two or more such lines (blank
 * lines between them are fine) with a method after it is that block: the lines
 * become the ingredients and the rest goes on to the parser. A single such line
 * is left alone, because it is not a block and there is nothing to separate it
 * from. Anything else is left exactly as it was.
 * @param source - The raw `.cook` file contents.
 */
function splitDeclaration(source: string): Declaration {
  const lines = source.split(LINE_BREAK);
  const firstBody = lines.findIndex(
    (line) => line.trim() !== '' && !line.startsWith('>>'),
  );
  if (firstBody === -1) {
    return { declared: [], rest: source };
  }
  const afterBlock = lines.findIndex(
    (line, index) =>
      index >= firstBody && line.trim() !== '' && !ingredientLine(line.trim()),
  );
  const block = lines
    .slice(firstBody, afterBlock === -1 ? lines.length : afterBlock)
    .map((line) => ingredientLine(line.trim()))
    .flatMap((match) => (match ? [match] : []));
  if (afterBlock === -1 || block.length < 2) {
    return { declared: [], rest: source };
  }
  return {
    declared: block.map((match) =>
      repaired({
        name: match.name.trim(),
        quantity: amountLabel(match.amount),
      }),
    ),
    rest: [...lines.slice(0, firstBody), ...lines.slice(afterBlock)].join('\n'),
  };
}

/**
 * Parse Cooklang source into a {@link ParsedRecipe}.
 *
 * A block of ingredient-only lines at the start is the recipe's ingredient
 * declaration (see {@link splitDeclaration}), not part of the method. It fills
 * the ingredients panel and is left out of `steps`, so the method starts with
 * the first thing to do and the ingredients are not listed twice. Ingredients
 * that were stored badly are repaired as they are read (see {@link repaired}).
 * An ingredient that the declaration already lists is not added a second time
 * when a step mentions it.
 *
 * The parser's own `Recipe` type declares different types from the ones used
 * here, though its runtime shape matches. So the parsed object is read through
 * the decoupled `RawRecipe` view, and nothing in this file depends on the
 * library's types.
 * @param source - The raw `.cook` file contents.
 * @param filename - Used as the title when the recipe has no `>> title:`.
 */
export function parseRecipe(source: string, filename: string): ParsedRecipe {
  const { declared, rest } = splitDeclaration(source);
  const raw: RawRecipe = new Recipe(rest);
  const metadata = raw.metadata ?? {};
  const title = metadata['title'] || filename.replace(COOK, '');

  const declaredNames = new Set(
    declared.map((index) => index.name.toLowerCase()),
  );
  const inline = (raw.ingredients ?? [])
    .map((index) =>
      repaired({ name: index.name ?? '', quantity: formatQuantity(index) }),
    )
    .filter((index) => !declaredNames.has(index.name.toLowerCase()));

  return {
    title,
    metadata: Object.entries(metadata).filter(([key]) => key !== 'title'),
    ingredients: [...declared, ...inline],
    cookware: (raw.cookwares ?? []).map((c) => c.name ?? ''),
    steps: (raw.steps ?? []).map((step) =>
      step
        .map((item) => toToken(item))
        .map((token) =>
          token.kind === 'ingredient'
            ? { ...token, ...repaired(token) }
            : token,
        ),
    ),
  };
}
