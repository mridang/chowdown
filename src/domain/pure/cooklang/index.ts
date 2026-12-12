/**
 * @packageDocumentation
 *
 * The public entry point of the Cooklang feature. It groups the raw-text
 * helpers that edit `.cook` files, the parser that turns a recipe into a
 * render-ready shape, the ingredient-line reader, and the unit conversions.
 * Import from here rather than from the individual files.
 */
export {
  appendCookingLog,
  appendNote,
  buildStubSource,
  domainOf,
  extractCookingLogs,
  extractNotes,
  flatNoteKey,
  isUncurated,
  normalizeSourceUrl,
  recipeDisplayName,
  removeEmptyMetadata,
  removeMetadata,
  removeNote,
  replaceNote,
  sanitiseName,
  sourceDomainOf,
  sourceUrlOf,
  UNCURATED_MARKER,
  uncuratedFilename,
  upsertMetadata,
  type CookingLogEntry,
  type Note,
} from '@/domain/pure/cooklang/cook-text';
export {
  formatQuantity,
  parseRecipe,
  type ParsedIngredient,
  type ParsedRecipe,
  type StepToken,
} from '@/domain/pure/cooklang/cooklang';
export {
  leadingUnit,
  parseIngredientLine,
  toCookIngredient,
  type ParsedIngredientLine,
} from '@/domain/pure/cooklang/ingredient-line';
export {
  convertQuantity,
  convertRecipe,
  isUnitSystem,
  scaleQuantity,
  toBaseAmount,
  type BaseAmount,
  type UnitSystem,
} from '@/domain/pure/cooklang/units';
