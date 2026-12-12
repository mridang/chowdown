/**
 * @packageDocumentation
 *
 * Made-up recipes for the public landing page. A visitor has not signed in, so
 * the page must never show the owner's saved recipes or hotlink photos from
 * other sites; these eight stand in for a collection, drawn as soft colour
 * tiles with no images. The first carries its Cooklang source, which the page
 * shows beside the finished recipe it produces.
 */

import type { CardRecipe } from '@/domain/pure/recipe/card-data';
import type { DifficultyLevel } from '@/domain/pure/recipe/card-style';

/** The soft colours a recipe tile can wear, re-exported for the landing page's mock-ups. */

/** A demo recipe is shaped like a saved one, but always has its facts. */
export type SampleRecipe = CardRecipe &
  Readonly<{
    minutes: number;
    servings: number;
    difficulty: DifficultyLevel;
  }>;

/** The sample recipes: always at least one, so the hero picture always has its recipe. */
export type SampleRecipes = readonly [SampleRecipe, ...SampleRecipe[]];

/** What each sample recipe states itself; the rest is the same for all of them. */
type BaseRecipe = Omit<
  SampleRecipe,
  'category' | 'diet' | 'method' | 'keywords'
>;

/** The eight recipes, the first of which becomes the featured one. */
const BASE: readonly [BaseRecipe, ...BaseRecipe[]] = [
  {
    id: 'a',
    title: 'Smoky Chipotle Chicken Tacos',
    site: 'seriouseats.com',
    minutes: 35,
    servings: 4,
    difficulty: 'Easy',
    cuisine: 'Mexican',
    protein: 'chicken',
    favourite: true,
    tone: 'flame',
  },
  {
    id: 'b',
    title: 'Aloo Chapli Kabab',
    site: 'bongeats.com',
    minutes: 45,
    servings: 6,
    difficulty: 'Medium',
    cuisine: 'Indian',
    protein: 'vegetable',
    favourite: false,
    tone: 'marigold',
  },
  {
    id: 'c',
    title: 'Spätzle und Rindergulasch',
    site: 'thewoksoflife.com',
    minutes: 150,
    servings: 6,
    difficulty: 'Hard',
    cuisine: 'German',
    protein: 'beef',
    favourite: false,
    tone: 'sand',
  },
  {
    id: 'd',
    title: '15-Minute Coconut Curry Noodle Soup',
    site: 'eatwell101.com',
    minutes: 15,
    servings: 2,
    difficulty: 'Easy',
    cuisine: 'Thai',
    protein: 'chicken',
    favourite: true,
    tone: 'forest',
  },
  {
    id: 'e',
    title: 'Mexican Meatballs with Salsa Verde',
    site: 'seriouseats.com',
    minutes: 50,
    servings: 4,
    difficulty: 'Medium',
    cuisine: 'Mexican',
    protein: 'beef',
    favourite: false,
    tone: 'flame',
  },
  {
    id: 'f',
    title: 'Bacon and Cheddar Puff Pinwheels',
    site: 'eatwell101.com',
    minutes: 30,
    servings: 8,
    difficulty: 'Easy',
    cuisine: 'American',
    protein: 'pork',
    favourite: false,
    tone: 'marigold',
  },
  {
    id: 'g',
    title: 'Slow Roasted Lamb Shoulder',
    site: 'thewoksoflife.com',
    minutes: 240,
    servings: 6,
    difficulty: 'Medium',
    cuisine: 'Middle Eastern',
    protein: 'lamb',
    favourite: false,
    tone: 'flame',
  },
  {
    id: 'h',
    title: 'Broccoli Cheddar Soup',
    site: 'seriouseats.com',
    minutes: 40,
    servings: 4,
    difficulty: 'Easy',
    cuisine: 'American',
    protein: 'vegetable',
    favourite: true,
    tone: 'forest',
  },
];

/**
 * The Cooklang source of the first sample recipe. It is the real syntax
 * (`@ingredient{amount%unit}`, `#cookware{}`, `~{time%unit}`), and its numbers
 * match the recipe's own facts: four servings, 35 minutes.
 */
const TACOS_COOKLANG = `>> title: Smoky Chipotle Chicken Tacos
>> servings: 4
>> time: 35%minutes
>> cuisine: Mexican

Blend @tinned tomatoes{400%g} and
@chipotle peppers in adobo{2}.

Soften @onion{1} in a #large pan{},
add @chicken thighs{600%g} and
simmer for ~{25%minutes}.

Warm @corn tortillas{8} and fill.
`;

/** A base recipe filled out with the facts every sample shares. */
function toSample(base: BaseRecipe): SampleRecipe {
  return {
    ...base,
    category: 'Main',
    diet: [],
    method: ['Stovetop'],
    keywords: [],
  };
}

const [FIRST, ...REST] = BASE;

/**
 * The featured recipe: the one the hero picture shows as a text file and as the
 * finished recipe. Alone among the samples it carries its Cooklang source.
 */
export const HERO_RECIPE: SampleRecipe = {
  ...toSample(FIRST),
  cooklang: TACOS_COOKLANG,
};

/** The sample recipes the landing page draws, the featured one first. */
export const RECIPES: SampleRecipes = [
  HERO_RECIPE,
  ...REST.map((base) => toSample(base)),
];
