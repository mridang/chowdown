/**
 * @packageDocumentation
 *
 * Deterministic conversion of recipe quantities between measurement systems, so
 * the MCP can show a recipe in the user's preferred units (metric, US, or
 * imperial) regardless of how it was written. Conversion is done on our side
 * (not the model's) so it is consistent and predictable.
 *
 * It handles the common cooking units: mass (g, kg, oz, lb), volume (ml, l,
 * tsp, tbsp, cup, fl oz) and temperature (°C, °F). It converts through a base
 * unit (grams, millilitres or °C) and writes the result in the target system
 * with sensible rounding. Unknown units and plain counts, such as "2 eggs", are
 * left untouched.
 */

import { formatQuantityNumber } from '@/domain/pure/format';
import type {
  ParsedIngredient,
  ParsedRecipe,
  StepToken,
} from '@/domain/pure/cooklang/cooklang';

const START_DIGITS_PLUS_SPACE_STAR = /^(\d+)\s*\/\s*(\d+)$/u;
const START_DIGITS_PLUS_SPACE_PLUS = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/u;
const START_DIGITS_PLUS_SPACE_STAR_2 = /^(\d+)?\s*([½⅓⅔¼¾⅛⅜⅝⅞])$/u;
const START_DIGITS_COLON_COMMA_DIGITS = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/u;
const START_DIGITS_ANY_COMMA_SLASH = /^[\d.,/]+/u;

/** Supported measurement systems. */
export type UnitSystem = 'metric' | 'us' | 'imperial';

/**
 * Whether `value` names one of the supported systems. When it does, TypeScript
 * narrows the value to {@link UnitSystem}.
 * @param value - Any string, such as a value from a query parameter.
 */
export function isUnitSystem(value: string): value is UnitSystem {
  const systems: readonly string[] = ['metric', 'us', 'imperial'];
  return systems.includes(value);
}

/** Mass units → grams. */
const MASS_TO_G = new Map<string, number>(
  Object.entries({
    g: 1,
    gram: 1,
    grams: 1,
    kg: 1000,
    kgs: 1000,
    mg: 0.001,
    kilo: 1000,
    kilos: 1000,
    kilogram: 1000,
    kilograms: 1000,
    gr: 1,
    gm: 1,
    gms: 1,
    oz: 28.3495,
    ounce: 28.3495,
    ounces: 28.3495,
    lb: 453.592,
    lbs: 453.592,
    pound: 453.592,
    pounds: 453.592,
  }),
);

/** Volume units → millilitres (cup/tbsp/tsp assumed US when used as a source). */
const VOL_TO_ML = new Map<string, number>(
  Object.entries({
    ml: 1,
    milliliter: 1,
    millilitre: 1,
    milliliters: 1,
    millilitres: 1,
    l: 1000,
    liter: 1000,
    litre: 1000,
    liters: 1000,
    litres: 1000,
    dl: 100,
    cl: 10,
    tbs: 14.7868,
    tbsps: 14.7868,
    tsps: 4.92892,
    qt: 946.353,
    pt: 473.176,
    tsp: 4.92892,
    teaspoon: 4.92892,
    teaspoons: 4.92892,
    tbsp: 14.7868,
    tablespoon: 14.7868,
    tablespoons: 14.7868,
    cup: 236.588,
    cups: 236.588,
    floz: 29.5735,
    pint: 473.176,
    pints: 473.176,
    quart: 946.353,
    quarts: 946.353,
  }),
);

/** A unit name and its size in millilitres. */
type VolumeTarget = readonly [unit: string, ml: number];

/** Target volume unit sizes (ml) per system, largest first, at least one each. */
const VOL_TARGETS: Readonly<
  Record<UnitSystem, readonly [VolumeTarget, ...VolumeTarget[]]>
> = {
  metric: [
    ['l', 1000],
    ['ml', 1],
  ],
  us: [
    ['cup', 236.588],
    ['tbsp', 14.7868],
    ['tsp', 4.92892],
  ],
  imperial: [
    ['cup', 284.131],
    ['tbsp', 17.7582],
    ['tsp', 5.91939],
  ],
};

/** Round to `step` (e.g. 0.25) then drop trailing zeros. */
function roundTo(value: number, step: number): string {
  const rounded = Math.round(value / step) * step;
  return formatQuantityNumber(rounded);
}

/** Parse the leading number of a quantity string, supporting simple fractions. */
function parseNumber(text: string): number | null {
  const frac = START_DIGITS_PLUS_SPACE_STAR.exec(text);
  if (frac) {
    return Number(frac[1]) / Number(frac[2]);
  }
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Format a mass given in grams for the target system. */
function formatMass(grams: number, system: UnitSystem): string {
  if (system === 'metric') {
    return grams >= 1000
      ? `${roundTo(grams / 1000, 0.01)} kg`
      : `${roundTo(grams, 1)} g`;
  }
  const oz = grams / 28.3495;
  return oz >= 16 ? `${roundTo(oz / 16, 0.05)} lb` : `${roundTo(oz, 0.1)} oz`;
}

/** The rounding step for each volume unit. Any other unit rounds to halves. */
const ROUNDING_STEP = new Map<string, number>(
  Object.entries({
    ml: 1,
    l: 0.01,
    cup: 0.25,
  }),
);

/**
 * Format a volume given in millilitres for the target system. It uses the
 * largest unit the volume fills, and "cups" for more than one cup. A volume
 * smaller than the smallest unit is written in that unit, rounded to halves.
 * @param ml - The volume in millilitres.
 * @param system - The system to write the result in.
 */
function formatVolume(ml: number, system: UnitSystem): string {
  const targets = VOL_TARGETS[system];
  const fitting = targets.find(([, size]) => ml >= size);
  if (fitting) {
    const [unit, size] = fitting;
    const step = ROUNDING_STEP.get(unit) ?? 0.5;
    const amount = roundTo(ml / size, step);
    return `${amount} ${unit === 'cup' && Number(amount) > 1 ? 'cups' : unit}`;
  }
  const [smallestUnit, smallestSize] = targets.at(-1) ?? targets[0];
  return `${roundTo(ml / smallestSize, 0.5)} ${smallestUnit}`;
}

/** What ends a line for `.` in a regular expression. */
const LINE_BREAK = /[\n\r\u2028\u2029]/u;

/**
 * Convert a single quantity string (e.g. "200 g", "2 cups", "180 C") to the
 * target system. Returns the input unchanged when there is no number, no unit,
 * or the unit is not recognised (counts like "2" stay "2"). The unit is the rest
 * of one line, so a line break inside it means the text is not a quantity.
 * @param quantity - The quantity as written, such as "200 g" or "2 cups".
 * @param system - The system to convert into.
 */
export function convertQuantity(quantity: string, system: UnitSystem): string {
  const text = quantity.trim();
  const number = START_DIGITS_ANY_COMMA_SLASH.exec(text)?.[0];
  const tail = text.slice(number?.length ?? 0);
  if (number === undefined || LINE_BREAK.test(tail.trimStart())) {
    return quantity;
  }
  const value = parseNumber(number.trim());
  const unit = tail
    .trim()
    .toLowerCase()
    .replaceAll('.', '')
    .replace('fl oz', 'floz');
  if (value === null || !unit) {
    return quantity;
  }
  const gramsPerUnit = MASS_TO_G.get(unit);
  if (gramsPerUnit !== undefined) {
    return formatMass(value * gramsPerUnit, system);
  }
  const mlPerUnit = VOL_TO_ML.get(unit);
  if (mlPerUnit !== undefined) {
    return formatVolume(value * mlPerUnit, system);
  }
  if (['c', '°c', 'celsius'].includes(unit)) {
    return system === 'metric'
      ? `${Math.round(value)} °C`
      : `${Math.round((value * 9) / 5 + 32)} °F`;
  }
  if (['f', '°f', 'fahrenheit'].includes(unit)) {
    return system === 'metric'
      ? `${Math.round(((value - 32) * 5) / 9)} °C`
      : `${Math.round(value)} °F`;
  }
  return quantity;
}

/** Convert every quantity in a parsed recipe to the target system. */
export function convertRecipe(
  recipe: Readonly<ParsedRecipe>,
  system: UnitSystem,
): ParsedRecipe {
  const ingredients: readonly ParsedIngredient[] = recipe.ingredients.map(
    (index) => ({
      ...index,
      quantity: index.quantity
        ? convertQuantity(index.quantity, system)
        : index.quantity,
    }),
  );
  const steps: readonly (readonly StepToken[])[] = recipe.steps.map((step) =>
    step.map((token) =>
      token.kind === 'ingredient' && token.quantity
        ? { ...token, quantity: convertQuantity(token.quantity, system) }
        : token,
    ),
  );
  return { ...recipe, ingredients, steps };
}

/** Fractions worth showing as fractions: `[value, label]`. */
const NICE_FRACTIONS: readonly (readonly [number, string])[] = [
  [0.125, '1/8'],
  [0.25, '1/4'],
  [1 / 3, '1/3'],
  [0.5, '1/2'],
  [2 / 3, '2/3'],
  [0.75, '3/4'],
];

/** A number as a cook writes it: "1 1/2", "3/4", "2.4". */
function formatAmount(value: number): string {
  const whole = Math.floor(value + 1e-9);
  const rest = value - whole;
  if (rest < 0.03) {
    return String(whole);
  }
  const near = NICE_FRACTIONS.find(([f]) => Math.abs(rest - f) < 0.03);
  if (near) {
    return whole > 0 ? `${whole} ${near[1]}` : near[1];
  }
  if (rest > 0.97) {
    return String(whole + 1);
  }
  return formatQuantityNumber(value, 1);
}

/** One number as written in a quantity: "2", "1.5", "1/2" or "1 1/2". */
const AMOUNT = String.raw`\d+(?:[.,]\d+)?(?:\s+\d+\s*\/\s*\d+|\s*\/\s*\d+)?`;
const SCALABLE = new RegExp(
  String.raw`^(${AMOUNT})(?:\s*[-–]\s*(${AMOUNT}))?\s*(.*)$`,
  'u',
);

/** Vulgar-fraction characters and what they are worth. */
const FRACTION_GLYPHS = new Map<string, number>(
  Object.entries({
    '½': 1 / 2,
    '⅓': 1 / 3,
    '⅔': 2 / 3,
    '¼': 1 / 4,
    '¾': 3 / 4,
    '⅛': 1 / 8,
    '⅜': 3 / 8,
    '⅝': 5 / 8,
    '⅞': 7 / 8,
  }),
);

/**
 * The value of an amount like "1 1/2", "3/4", "½" or "2,5". A comma between
 * groups of three digits is a thousands separator, so "1,000" is a thousand. A
 * comma with fewer digits after it is a decimal point, so "2,5" is two and a
 * half. Undefined if the text is not an amount.
 * @param text - The amount alone, with no unit.
 */
function amountValue(text: string): number | undefined {
  if (START_DIGITS_COLON_COMMA_DIGITS.test(text)) {
    return Number(text.replaceAll(',', ''));
  }
  const glyph = START_DIGITS_PLUS_SPACE_STAR_2.exec(text);
  if (glyph) {
    return Number(glyph[1] ?? 0) + (FRACTION_GLYPHS.get(glyph[2] ?? '') ?? 0);
  }
  const mixed = START_DIGITS_PLUS_SPACE_PLUS.exec(text);
  if (mixed) {
    return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  }
  const frac = START_DIGITS_PLUS_SPACE_STAR.exec(text);
  if (frac) {
    return Number(frac[1]) / Number(frac[2]);
  }
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Scale a quantity by a factor ("2 tbsp" × 2 → "4 tbsp", "1/2 cup" × 3 →
 * "1 1/2 cup", "3-4" × 2 → "6-8"). Quantities that are not numbers ("a pinch",
 * "to taste") come back unchanged, and so does everything when the factor is 1.
 */
export function scaleQuantity(quantity: string, factor: number): string {
  if (factor === 1 || !Number.isFinite(factor) || factor <= 0) {
    return quantity;
  }
  const match = SCALABLE.exec(quantity.trim());
  if (!match) {
    return quantity;
  }
  const low = amountValue((match[1] ?? '').trim());
  const high = match[2] ? amountValue(match[2].trim()) : undefined;
  if (low === undefined || (match[2] && high === undefined)) {
    return quantity;
  }
  const amount =
    high === undefined
      ? formatAmount(low * factor)
      : `${formatAmount(low * factor)}-${formatAmount(high * factor)}`;
  const unit = (match[3] ?? '').trim();
  return unit ? `${amount} ${unit}` : amount;
}

/** A number with thousands separators: `1,200` or `1,200.5`. */
const THOUSANDS_NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?`;

/** An optional whole number and a vulgar fraction: `½`, `1½`, `1 ½`. */
const VULGAR_NUMBER = String.raw`\d*\s*[½⅓⅔¼¾⅛⅜⅝⅞]`;

/** A plain number, a decimal, or a mixed or simple fraction: `3`, `2.5`, `1 1/2`, `1/2`. */
const PLAIN_NUMBER = String.raw`\d+(?:[.,]\d+)?(?:\s+\d+\s*\/\s*\d+|\s*\/\s*\d+)?`;

/** The number a quantity starts with, in whichever of the three notations it is written. */
export const LEADING_NUMBER = new RegExp(
  `^(${[THOUSANDS_NUMBER, VULGAR_NUMBER, PLAIN_NUMBER].join('|')})`,
  'u',
);

/** How much of something, in a base unit, so two quantities can be compared. */
export interface BaseAmount {
  readonly dimension: 'mass' | 'volume' | 'count';
  /** Grams, millilitres, or a plain count. */
  readonly amount: number;
  /** For a count: what is being counted ("cloves", "cans"), if anything. */
  readonly unit?: string;
}

/**
 * A quantity ("400 g", "2 cups", "3", "2 cloves") as an amount in grams,
 * millilitres or a count, or undefined when it has no number. Lets callers
 * compare "400 g" with "1 lb" or "2 cups" with "500 ml".
 */
export function toBaseAmount(quantity: string): BaseAmount | undefined {
  const match = LEADING_NUMBER.exec(quantity.trim());
  const tail = quantity.trim().slice(match?.[0].length ?? 0);
  if (!match || LINE_BREAK.test(tail.trimStart())) {
    return undefined;
  }
  const value = amountValue((match[1] ?? '').trim());
  if (value === undefined) {
    return undefined;
  }
  const unit = tail
    .trim()
    .toLowerCase()
    .replaceAll('.', '')
    .replace('fl oz', 'floz');
  const gramsPerUnit = MASS_TO_G.get(unit);
  if (gramsPerUnit !== undefined) {
    return { dimension: 'mass', amount: value * gramsPerUnit };
  }
  const mlPerUnit = VOL_TO_ML.get(unit);
  if (mlPerUnit !== undefined) {
    return { dimension: 'volume', amount: value * mlPerUnit };
  }
  return unit
    ? { dimension: 'count', amount: value, unit }
    : { dimension: 'count', amount: value };
}
