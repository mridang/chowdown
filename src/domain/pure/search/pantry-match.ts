/**
 * @packageDocumentation
 *
 * "I have 3 tomatoes and 400 g of pasta. What can I make?" This file matches
 * what a person has against the ingredient lists of their recipes.
 *
 * Names are compared loosely: plurals, descriptors ("chopped", "fresh") and
 * regional words (aubergine / eggplant) are smoothed over, any pasta shape
 * counts as pasta, and a processed form or a different product is not the raw
 * thing (tomato paste is not a tomato, coconut milk is not milk). Where both
 * sides give an amount in comparable units, the amount is checked too, so 400 g
 * of pasta does not cover a recipe that wants 500 g. Salt, pepper, water and
 * cooking oil are assumed to be in the kitchen.
 */

import { foldText } from '@/domain/pure/format';
import { toBaseAmount } from '@/domain/pure/cooklang';
import { own } from '@/domain/pure/util/own';
import type { BaseAmount } from '@/domain/pure/cooklang';

const collator = new Intl.Collator();

const A_HYPHEN_Z_PLUS = /[^a-z]+/u;
const ES = /(?:ch|sh|x|z|ss|o)es$/u;
const COLON_IE_OR_Y_END = /(?:ie|y)$/u;
const A_HYPHEN_Z = /[a-z]/iu;
const OF = /^of\s+/iu;
const WHITESPACE_RUN = /\s+/u;
const START_X_SPACE_STAR = /^[x×]\s*/iu;
const TRAILING_DOT = /\.$/u;
const ONE_TWO_THREE =
  /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/iu;
const DOZEN = /^dozen/iu;
const START_COLON_AN_OR_ONE = /^(?:an?|one)\s+(?=([a-z]+)\b)/iu;
const HALF_AN = /^half an? /iu;
const AN_DOZEN = /^an? dozen\b/iu;
const HALF_AN_DOZEN = /^half an? dozen\b/iu;

/** Something the person has, with an amount when they gave one. */
export interface PantryItem {
  readonly name: string;
  readonly quantity?: string;
}

/** Words that name a unit or a container rather than the thing itself. */
const UNIT_WORDS = new Set([
  'g',
  'gr',
  'gm',
  'gms',
  'gram',
  'grams',
  'mg',
  'kg',
  'kgs',
  'kilo',
  'kilos',
  'kilogram',
  'kilograms',
  'oz',
  'ounce',
  'ounces',
  'lb',
  'lbs',
  'pound',
  'pounds',
  'ml',
  'millilitre',
  'millilitres',
  'milliliter',
  'milliliters',
  'l',
  'litre',
  'litres',
  'liter',
  'liters',
  'dl',
  'cl',
  'cup',
  'cups',
  'tbsp',
  'tbsps',
  'tbs',
  'tablespoon',
  'tablespoons',
  'tsp',
  'tsps',
  'teaspoon',
  'teaspoons',
  'pint',
  'pints',
  'pt',
  'quart',
  'quarts',
  'qt',
  'can',
  'cans',
  'tin',
  'tins',
  'clove',
  'cloves',
  'bunch',
  'bunches',
  'packet',
  'packets',
  'pack',
  'packs',
  'bag',
  'bags',
  'jar',
  'jars',
  'slice',
  'slices',
  'piece',
  'pieces',
  'pc',
  'pcs',
  'stick',
  'sticks',
  'head',
  'heads',
  'bulb',
  'bulbs',
  'bottle',
  'bottles',
  'loaf',
  'loaves',
  'carton',
  'cartons',
  'dozen',
  'pinch',
  'handful',
  'sprig',
  'sprigs',
  'stalk',
  'stalks',
  'knob',
  'dash',
  'box',
  'boxes',
]);

/** Whether a word is a unit or container ("g", "cups", "tin"). */
export function isUnitWord(word: string): boolean {
  return UNIT_WORDS.has(word.replace(TRAILING_DOT, '').toLowerCase());
}

/** Containers: "2 x 400g tins of tomatoes" is 800 g of tomatoes. */
const CONTAINERS = new Set([
  'can',
  'cans',
  'tin',
  'tins',
  'packet',
  'packets',
  'pack',
  'packs',
  'bag',
  'bags',
  'jar',
  'jars',
  'bottle',
  'bottles',
  'carton',
  'cartons',
  'box',
  'boxes',
]);

/** The number words people type for small counts. */
const NUMBER_WORDS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

/** A number as people write it: 3, 1.5, 1,5, 1,000, 1/2, 1 1/2, ½, 1½. */
const NUM =
  String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\s*[½⅓⅔¼¾⅛⅜⅝⅞]|` +
  String.raw`\d+(?:[.,]\d+)?(?:\s+\d+\s*/\s*\d+|\s*/\s*\d+)?`;

/** Say "half a dozen" and "two" the way a number would be written. */
function numberFromWords(text: string): string {
  return text
    .replace(HALF_AN_DOZEN, '6')
    .replace(AN_DOZEN, '12')
    .replace(HALF_AN, '0.5 ')
    .replace(START_COLON_AN_OR_ONE, (whole, unit: string) =>
      UNIT_WORDS.has(unit.toLowerCase()) && !DOZEN.test(unit) ? '1 ' : whole,
    )
    .replace(ONE_TWO_THREE, (_, word: string) =>
      String(own(NUMBER_WORDS, word.toLowerCase())),
    );
}

/** A unit word without its full stop, lower-cased. */
function unitWord(word: string): string {
  return word.replace(TRAILING_DOT, '').toLowerCase();
}

/** The leading amount and unit of a pantry string, and what is left as the name. */
function leadingAmount(
  text: string,
): { quantity: string; name: string } | undefined {
  const packs = new RegExp(
    String.raw`^(\d+)\s*[x×]\s*(${NUM})\s*([a-zA-Z]+\.?)?\s*(.*)$`,
    'u',
  ).exec(text);
  if (packs) {
    const size = (packs[2] ?? '').trim();
    const unit = unitWord(packs[3] ?? '');
    const packTotal = Number(packs[1]) * Number(size.replace(',', '.'));
    if (UNIT_WORDS.has(unit) && Number.isFinite(packTotal)) {
      return {
        quantity: `${packTotal} ${unit}`,
        name: withoutContainer(packs[4] ?? ''),
      };
    }
  }
  const lead = new RegExp(String.raw`^(${NUM})\s*(.*)$`, 'u').exec(text);
  if (!lead?.[2]) {
    return undefined;
  }
  const amount = (lead[1] ?? '').trim();
  const words = lead[2].trim().split(WHITESPACE_RUN);
  const [firstWord = ''] = words;
  if (words.length > 1 && UNIT_WORDS.has(unitWord(firstWord))) {
    const rest = words.slice(1).join(' ');
    return {
      quantity: `${amount} ${unitWord(firstWord)}`,
      name: rest.replace(OF, ''),
    };
  }
  return {
    quantity: amount,
    name: words.join(' ').replace(START_X_SPACE_STAR, ''),
  };
}

/** "tins of tomatoes" → "tomatoes". */
function withoutContainer(text: string): string {
  const words = text.trim().split(WHITESPACE_RUN);
  const rest =
    words.length > 1 && CONTAINERS.has(unitWord(words[0] ?? ''))
      ? words.slice(1).join(' ')
      : text.trim();
  return rest.replace(OF, '');
}

/**
 * Read a free-text item such as "3 tomatoes", "400g pasta", "1 can of
 * chickpeas", "a dozen eggs" or "tomatoes (3)" into a name and an amount. Plain
 * names ("onions") have no amount. Text with no name in it gives an empty name.
 *
 * @param text - What the person typed for one pantry item.
 * @returns The item's name, and its amount when one was given.
 */
export function parsePantryItem(text: string): PantryItem {
  const trimmed = text.trim();
  const spoken = numberFromWords(trimmed);
  const leading = leadingAmount(spoken);
  if (leading) {
    return leading.name
      ? { name: leading.name, quantity: leading.quantity }
      : { name: '' };
  }
  const after = new RegExp(
    String.raw`^(.+?)\s*(?:\(\s*(${NUM})\s*\)|,\s*(${NUM}))$`,
    'u',
  ).exec(trimmed);
  if (after) {
    return {
      name: (after[1] ?? '').trim(),
      quantity: (after[2] ?? after[3] ?? '').trim(),
    };
  }
  return { name: A_HYPHEN_Z.test(trimmed) ? trimmed : '' };
}

/** Words that describe an ingredient without changing what it is. */
const DESCRIPTORS = new Set([
  'fresh',
  'chopped',
  'diced',
  'sliced',
  'minced',
  'grated',
  'large',
  'small',
  'medium',
  'ripe',
  'whole',
  'dried',
  'dry',
  'finely',
  'roughly',
  'boneless',
  'skinless',
  'canned',
  'tinned',
  'frozen',
  'raw',
  'cooked',
  'peeled',
  'crushed',
  'of',
  'a',
  'the',
  'and',
  'or',
  'to',
  'taste',
  'optional',
  'extra',
  'good',
  'quality',
  'plain',
  'unsalted',
  'salted',
]);

/** Words that mean the same thing, mapped to one. */
const SYNONYMS = {
  aubergine: 'eggplant',
  courgette: 'zucchini',
  capsicum: 'pepper',
  chilli: 'chili',
  chile: 'chili',
  garbanzo: 'chickpea',
  beetroot: 'beet',
  rocket: 'arugula',
  prawn: 'shrimp',
  spaghetti: 'pasta',
  penne: 'pasta',
  fusilli: 'pasta',
  macaroni: 'pasta',
  linguine: 'pasta',
  rigatoni: 'pasta',
  tagliatelle: 'pasta',
  fettuccine: 'pasta',
  farfalle: 'pasta',
  yoghurt: 'yogurt',
  soya: 'soy',
  scallion: 'scallion',
};

/**
 * Words that say what a thing is without being named: "cheddar" is a cheese and
 * "ramen" is a noodle, so each side of a comparison gains the word it implies
 * and "cheddar" meets "cheddar cheese".
 */
const IMPLIES = {
  cheddar: 'cheese',
  parmesan: 'cheese',
  mozzarella: 'cheese',
  feta: 'cheese',
  ricotta: 'cheese',
  gouda: 'cheese',
  brie: 'cheese',
  ramen: 'noodle',
  udon: 'noodle',
  soba: 'noodle',
  vermicelli: 'noodle',
  vanilla: 'extract',
};

/**
 * Words that, on one side only, make it a different thing: a processed form
 * ("tomato paste"), a different product ("coconut milk", "peanut butter",
 * "rice paper") or a different part of the plant ("banana leaf"). Most
 * qualifiers are harmless ("flour tortillas" are still tortillas), so this lists
 * only the ones that change what you would buy.
 */
const DIFFERENT_THING = new Set([
  'paste',
  'sauce',
  'puree',
  'stock',
  'broth',
  'powder',
  'juice',
  'extract',
  'vinegar',
  'seasoning',
  'ketchup',
  'soup',
  'syrup',
  'zest',
  'oil',
  'cube',
  'dressing',
  'mix',
  'wine',
  'paper',
  'chip',
  'leaf',
  'chestnut',
  'tartar',
  'chocolate',
  'bean',
  'green',
  'krispie',
  'noodle',
  'sprout',
  'flake',
  'coconut',
  'almond',
  'soy',
  'oat',
  'cashew',
  'peanut',
  'hazelnut',
  'macadamia',
  'sweet',
  'sun',
  'cauliflower',
  'condensed',
  'evaporated',
  'smoked',
  'pickled',
  'tortilla',
  'pepper',
  'jack',
  'cod',
  'butter',
  'milk',
  'cream',
]);

/** Plurals that do not follow the rules. */
const IRREGULAR = {
  leaves: 'leaf',
  loaves: 'loaf',
  halves: 'half',
  knives: 'knife',
  anchovies: 'anchovy',
};

/**
 * One word reduced to a form shared by its singular and plural, so "clove" and
 * "cloves", "chilies" and "chili", "radishes" and "radish" all meet.
 */
function stem(word: string): string {
  const w = singular(own(IRREGULAR, word) ?? word);
  return w.length > 3 && COLON_IE_OR_Y_END.test(w)
    ? w.replace(COLON_IE_OR_Y_END, 'i')
    : w;
}

/** A word with a regular plural ending taken off, if it has one. */
function singular(w: string): string {
  if (w.length <= 3) {
    return w;
  }
  if (w.endsWith('ies') && w.length > 4) {
    return `${w.slice(0, -3)}y`;
  }
  if (ES.test(w)) {
    return w.slice(0, -2);
  }
  if (w.endsWith('ss') || w.endsWith('us') || w.endsWith('is')) {
    return w;
  }
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

/** Meats that turn "mince" into ground meat. */
const MEATS: ReadonlySet<string> = new Set([
  'beef',
  'pork',
  'lamb',
  'chicken',
  'turkey',
  'mutton',
]);

/** Spring and green onions are scallions, not onions. */
function withScallions(words: readonly string[]): readonly string[] {
  return words.includes('onion') &&
    (words.includes('spring') || words.includes('green'))
    ? [
        ...words.filter((w) => !['onion', 'spring', 'green'].includes(w)),
        'scallion',
      ]
    : words;
}

/**
 * Coriander on its own is the herb, but "ground coriander" and the seeds are
 * the spice.
 */
function withHerbCoriander(words: readonly string[]): readonly string[] {
  const isSpice = ['seed', 'ground', 'powder'].some((w) => words.includes(w));
  return words.includes('coriander') && !isSpice
    ? words.map((w) => (w === 'coriander' ? 'cilantro' : w))
    : words;
}

/** Mince is ground meat. On its own it stays "mince". */
function withGroundMeat(words: readonly string[]): readonly string[] {
  return words.includes('mince') && words.some((w) => MEATS.has(w))
    ? words.map((w) => (w === 'mince' ? 'ground' : w))
    : words;
}

/** Each word followed by the word it implies ("cheddar" also says "cheese"). */
function withImplied(words: readonly string[]): readonly string[] {
  return [
    ...words,
    ...words.flatMap((w) => {
      const implied = own(IMPLIES, w);
      return implied ? [implied] : [];
    }),
  ];
}

/** `name` with every `(…)` group, up to the first `)` after its `(`, replaced by a space. */
function withoutParentheses(name: string): string {
  const cut = (out: string, from: number): string => {
    const open = name.indexOf('(', from);
    const close = open === -1 ? -1 : name.indexOf(')', open + 1);
    return close === -1
      ? out + name.slice(from)
      : cut(`${out}${name.slice(from, open)} `, close + 1);
  };
  return cut('', 0);
}

/**
 * The meaningful words of an ingredient name: singular, synonyms folded.
 *
 * @param name - The ingredient name as written.
 * @returns The distinct words that describe what the ingredient is.
 */
export function ingredientWords(name: string): readonly string[] {
  const words = foldText(withoutParentheses(name))
    .split(A_HYPHEN_Z_PLUS)
    .filter((w) => w && !DESCRIPTORS.has(w))
    .map((w) => stem(w))
    .map((w) => stem(own(SYNONYMS, w) ?? w))
    .filter((w) => !DESCRIPTORS.has(w));
  return [
    ...new Set(
      withImplied(withGroundMeat(withHerbCoriander(withScallions(words)))),
    ),
  ];
}

/**
 * Whether what the person has covers what the recipe asks for. Every word of
 * the shorter name must appear in the longer one, so a general item ("cheese")
 * covers a specific one ("cheddar"), but an extra word that makes it a
 * different thing ("tomato" vs "tomato paste") does not.
 *
 * @param have - The name of the item the person has.
 * @param need - The ingredient name the recipe asks for.
 * @returns `true` when the item can stand in for the ingredient.
 */
export function sameIngredient(have: string, need: string): boolean {
  const a = ingredientWords(have);
  const b = ingredientWords(need);
  if (a.length === 0 || b.length === 0) {
    return false;
  }
  const [small, big] = a.length <= b.length ? [a, b] : [b, a];
  if (!small.every((w) => big.includes(w))) {
    return false;
  }
  const extra = big.filter((w) => !small.includes(w));
  if (small.includes('cream') && extra.includes('cheese')) {
    return false;
  }
  return !extra.some((w) => DIFFERENT_THING.has(w));
}

/** The words a kitchen staple can be made of and still be one. */
const STAPLE_WORDS = new Set([
  'salt',
  'pepper',
  'water',
  'oil',
  'ice',
  'and',
  'or',
  'a',
  'to',
  'for',
  'kosher',
  'sea',
  'table',
  'fine',
  'coarse',
  'ground',
  'black',
  'white',
  'freshly',
  'extra',
  'virgin',
  'light',
  'neutral',
  'cooking',
  'olive',
  'vegetable',
  'cold',
  'hot',
  'warm',
  'boiling',
  'filtered',
  'tap',
  'taste',
  'seasoning',
  'frying',
  'pinch',
  'of',
  'some',
  'the',
]);

/**
 * Whether an ingredient is a kitchen staple: salt, pepper, water, plain
 * cooking oil or ice, by the whole name. Bell peppers, salt cod, sesame oil and
 * coconut water are not, and neither are pepper flakes or garlic powder.
 *
 * @param name - The ingredient name as written.
 * @returns `true` when the whole name is a staple.
 */
export function isStaple(name: string): boolean {
  const words = foldText(withoutParentheses(name))
    .split(A_HYPHEN_Z_PLUS)
    .filter(Boolean);
  return (
    words.length > 0 &&
    words.every((w) => STAPLE_WORDS.has(w)) &&
    words.some((w) => ['salt', 'pepper', 'water', 'oil', 'ice'].includes(w))
  );
}

/** A recipe's ingredient as the matcher needs it. */
export interface RecipeIngredient {
  readonly name: string;
  readonly quantity: string;
}

/** An ingredient the person has some of, but less than the recipe wants. */
export interface ShortIngredient {
  readonly name: string;
  readonly have: string;
  readonly need: string;
}

/** How a recipe fares against what the person has. */
export interface PantryMatch {
  /** Ingredients the person has, by the recipe's name for them. */
  readonly covered: readonly string[];
  /** Ingredients they lack. */
  readonly missing: readonly string[];
  /** Ingredients they have, but not enough of. */
  readonly short: readonly ShortIngredient[];
  /** How many of the person's own items the recipe uses. */
  readonly used: number;
}

/** Whether two amounts count the same thing and so can be added or compared. */
function comparable(a: BaseAmount, b: BaseAmount): boolean {
  if (a.dimension !== b.dimension) {
    return false;
  }
  if (a.dimension !== 'count') {
    return true;
  }
  return stem(a.unit ?? '') === stem(b.unit ?? '');
}

/** The unit a dimension is always shown in. Counts keep their own unit. */
const FIXED_UNITS = {
  mass: 'g',
  volume: 'ml',
};

/** An amount as text, for messages: "800 g", "3 cloves". */
function describeAmount(amount: BaseAmount): string {
  const n = Math.round(amount.amount * 100) / 100;
  const unit = own(FIXED_UNITS, amount.dimension) ?? amount.unit;
  return unit ? `${n} ${unit}` : String(n);
}

/** The sum of amounts that can be added, or undefined if any cannot. */
function total(amounts: readonly BaseAmount[]): BaseAmount | undefined {
  const [first, ...rest] = amounts;
  if (!first || rest.some((a) => !comparable(first, a))) {
    return undefined;
  }
  return { ...first, amount: amounts.reduce((sum, a) => sum + a.amount, 0) };
}

/** How alike two names are, 0 to 1, so the best pantry item can be preferred. */
function similarity(a: string, b: string): number {
  const x = ingredientWords(a);
  const y = ingredientWords(b);
  const shared = x.filter((w) => y.includes(w)).length;
  return shared / new Set([x, y].flat()).size;
}

/** What matching one (possibly repeated) recipe ingredient came to. */
type IngredientOutcome =
  | { readonly kind: 'missing'; readonly name: string }
  | { readonly kind: 'staple' }
  | {
      readonly kind: 'covered';
      readonly name: string;
      /** Which of the person's items covered it, by position. */
      readonly itemIndexes: readonly number[];
      readonly short?: ShortIngredient;
    };

/** A pantry item that has an amount, with that amount already parsed. */
interface MeasuredItem {
  readonly quantity: string;
  readonly amount: BaseAmount;
}

/**
 * Whether the person has enough of an ingredient, given the items that cover
 * it: their amounts are added up (when they said how much) and compared with
 * everything the recipe wants of it. Returns what is short, or undefined when
 * there is enough or the amounts cannot be compared.
 */
function shortfall(
  lines: readonly RecipeIngredient[],
  first: RecipeIngredient,
  matching: readonly PantryItem[],
): ShortIngredient | undefined {
  const needs = lines.flatMap((l) => {
    const amount = toBaseAmount(l.quantity);
    return amount ? [amount] : [];
  });
  const need = needs.length === lines.length ? total(needs) : undefined;
  const measured = matching
    .flatMap((item) =>
      item.quantity ? [{ item, quantity: item.quantity }] : [],
    )
    .toSorted(
      (p, q) =>
        similarity(q.item.name, first.name) -
        similarity(p.item.name, first.name),
    )
    .flatMap((h): readonly MeasuredItem[] => {
      const amount = toBaseAmount(h.quantity);
      return amount ? [{ quantity: h.quantity, amount }] : [];
    });
  const usable = measured.filter((h) => need && comparable(h.amount, need));
  const have = total(usable.map((h) => h.amount));
  if (!need || !have || have.amount >= need.amount * 0.99) {
    return undefined;
  }
  return {
    name: first.name,
    have: usable.map((h) => h.quantity).join(' + '),
    need: lines.length === 1 ? first.quantity : describeAmount(need),
  };
}

/** Match one ingredient, listed on one or more lines, against the pantry. */
function matchIngredient(
  lines: readonly RecipeIngredient[],
  pantry: readonly PantryItem[],
  assumeStaples: boolean,
): IngredientOutcome {
  const [first] = lines;
  if (!first) {
    return { kind: 'staple' };
  }
  const matching = pantry
    .values()
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => sameIngredient(item.name, first.name))
    .toArray();
  if (matching.length === 0) {
    return assumeStaples && isStaple(first.name)
      ? { kind: 'staple' }
      : { kind: 'missing', name: first.name };
  }
  const short = shortfall(
    lines,
    first,
    matching.map(({ item }) => item),
  );
  return {
    kind: 'covered',
    name: first.name,
    itemIndexes: matching.map(({ index }) => index),
    ...(short ? { short } : {}),
  };
}

/**
 * Match one recipe's ingredients against the person's items. Lines that name the
 * same ingredient are grouped and checked together.
 *
 * @param ingredients - The recipe's ingredient lines.
 * @param pantry - What the person has.
 * @param options - `assumeStaples` (on by default) treats salt, pepper, water, oil and ice as always present.
 * @returns What the recipe has, lacks and has too little of.
 */
export function matchRecipe(
  ingredients: readonly RecipeIngredient[],
  pantry: readonly PantryItem[],
  options: Readonly<{ assumeStaples?: boolean }> = {},
): PantryMatch {
  const assumeStaples = options.assumeStaples ?? true;
  const groups = Map.groupBy(
    ingredients,
    (ingredient) =>
      ingredientWords(ingredient.name)
        .toSorted((a, b) => collator.compare(a, b))
        .join(' ') || ingredient.name,
  );
  const outcomes = Array.from(groups.values(), (lines) =>
    matchIngredient(lines, pantry, assumeStaples),
  );
  const covered = outcomes.flatMap((o) => (o.kind === 'covered' ? [o] : []));
  return {
    covered: covered.map((o) => o.name),
    missing: outcomes.flatMap((o) => (o.kind === 'missing' ? [o.name] : [])),
    short: covered.flatMap((o) => (o.short ? [o.short] : [])),
    used: new Set(covered.flatMap((o) => o.itemIndexes)).size,
  };
}

/** A recipe with its match, ready to rank. */
export interface RankedMatch<T> {
  readonly recipe: T;
  readonly match: PantryMatch;
}

/** Matches split into what can be cooked now and what is nearly there. */
export interface RankedMatches<T> {
  readonly canMake: readonly RankedMatch<T>[];
  readonly almost: readonly RankedMatch<T>[];
}

/**
 * Split matches into what can be cooked now and what is nearly there, best
 * first. A recipe must use at least one of the person's items to count.
 *
 * @param matches - The matches to rank.
 * @param allowMissing - The most missing or short ingredients a recipe can have and still count as almost there.
 * @returns The recipes that can be made now, and those that are almost there.
 */
export function rankMatches<T>(
  matches: readonly RankedMatch<T>[],
  allowMissing: number,
): RankedMatches<T> {
  const usable = matches.filter((m) => m.match.used > 0);
  const gap = (m: RankedMatch<T>) =>
    m.match.missing.length + m.match.short.length;
  const byFit = (a: RankedMatch<T>, b: RankedMatch<T>) =>
    gap(a) - gap(b) || b.match.used - a.match.used;
  return {
    canMake: usable.filter((m) => gap(m) === 0).toSorted(byFit),
    almost: usable
      .filter((m) => gap(m) > 0 && gap(m) <= allowMissing)
      .toSorted(byFit),
  };
}
