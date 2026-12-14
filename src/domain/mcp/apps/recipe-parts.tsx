/* eslint-disable tailwindcss/no-custom-classname -- the widget's classes are defined in src/views/styles.ts, not in a CSS file. */

/**
 * @packageDocumentation
 *
 * The pieces of a recipe that more than one View draws: the recipe's meta row,
 * a method step with its highlighted ingredient/cookware/timer tokens, and the
 * full-width recipe layout. The recipe card View uses them for its expanded
 * mode and the recipe list View reuses them when it has to show a recipe
 * itself (hosts that cannot send a message back to the chat).
 */

import { safeHttpUrl, sourceHost } from '@/domain/mcp/apps/follow-up';
import type { ReactElement } from 'react';

import type { StepToken } from '@/domain/pure/cooklang';
import type { RecipeCardData } from '@/domain/mcp/ui-types';

/** The small label above a title: "Recipe" or "Recipe idea". */
export function Eyebrow({
  uncurated,
}: Readonly<{ uncurated: boolean }>): ReactElement {
  return (
    <div className="eyebrow">
      <span className="dot" aria-hidden="true" />
      {uncurated ? 'Recipe idea' : 'Recipe'}
    </div>
  );
}

/** The row of facts under a title (servings, time, cuisine…), or nothing if there are none. */
export function MetaRow({
  metadata,
}: Readonly<{ metadata: RecipeCardData['metadata'] }>): ReactElement | null {
  return metadata.length > 0 ? (
    <div className="meta">
      {metadata.map(([key, value], index) => (
        <span key={key}>
          {index > 0 ? (
            <span className="sep" aria-hidden="true">
              ·&nbsp;
            </span>
          ) : null}
          <b>{key}</b> {value}
        </span>
      ))}
    </div>
  ) : null;
}

/** One piece of a method step. */
function Token({ token }: Readonly<{ token: StepToken }>): ReactElement {
  switch (token.kind) {
    case 'text': {
      return <span>{token.text}</span>;
    }
    case 'ingredient': {
      return (
        <span className="tok-ing">
          {token.name}
          {token.quantity ? (
            <span className="tok-q"> ({token.quantity})</span>
          ) : null}
        </span>
      );
    }
    case 'cookware': {
      return <span className="tok-cook">{token.name}</span>;
    }
    case 'timer': {
      return <span className="tok-timer">{token.label}</span>;
    }
    // no default
  }
}

/** Render one Cooklang step as text with highlighted ingredient/cookware/timer tokens. */
export function Step({
  tokens,
}: Readonly<{ tokens: readonly StepToken[] }>): ReactElement {
  return (
    <p>
      {tokens.map((token, index) => (
        <Token key={index} token={token} />
      ))}
    </p>
  );
}

/**
 * Moves keyboard focus to an element when it first appears. A module-level
 * function on purpose: React calls a ref callback again whenever its identity
 * changes, and an inline arrow would steal focus on every re-render. Also used
 * to put focus back where the person was after they leave an expanded layout.
 */
export function focusWhenShown(element: HTMLElement | null): void {
  element?.focus({ preventScroll: true });
}

/** Tells the person where to leave fullscreen when the Back button cannot. */
export function CloseHint(): ReactElement {
  return (
    <output className="status-line hint">
      Use the close button in the header to leave fullscreen.
    </output>
  );
}

/** What the full recipe layout needs from its View. */
export interface FullRecipeProps {
  readonly recipe: RecipeCardData;
  /** Leave the expanded layout. Shown as a "Back" button when given. */
  readonly onBack?: () => void;
  /** Shown beside Back when the host would not leave fullscreen: where to find its close control. */
  readonly closeHint?: boolean;
  /** Open a web page through the host. The source link is shown only when given. */
  readonly onOpenLink?: (url: string) => void;
}

/**
 * The expanded recipe: ingredients, cookware, method and cooking log. Takes
 * keyboard focus when it appears (the control that opened it has just gone away,
 * and focus would otherwise be lost), and offers a way back.
 */
export function FullRecipe({
  recipe,
  onBack,
  closeHint = false,
  onOpenLink,
}: Readonly<FullRecipeProps>): ReactElement {
  const source = safeHttpUrl(recipe.source);
  const host = sourceHost(recipe.source);
  return (
    <section
      className="full"
      aria-labelledby="recipe-title"
      tabIndex={-1}
      ref={focusWhenShown}
    >
      {onBack ? (
        <div className="toolbar">
          <button type="button" className="btn ghost" onClick={onBack}>
            Back
          </button>
          {closeHint ? <CloseHint /> : null}
        </div>
      ) : null}
      <Eyebrow uncurated={recipe.uncurated} />
      <h1 className="title" id="recipe-title">
        {recipe.title}
      </h1>
      <MetaRow metadata={recipe.metadata} />
      {source && onOpenLink ? (
        <button
          type="button"
          className="link"
          onClick={() => onOpenLink(source)}
        >
          Open the original recipe{host ? ` on ${host}` : ''}
        </button>
      ) : null}
      <div className="cols">
        <aside className="panel" aria-labelledby="ingredients-heading">
          <h2 className="h2" id="ingredients-heading">
            Ingredients
          </h2>
          <ul className="ings">
            {recipe.ingredients.map((ingredient, index) => (
              <li className="ing" key={`${ingredient.name}-${index}`}>
                <span>{ingredient.name}</span>
                {ingredient.quantity ? (
                  <span className="q">{ingredient.quantity}</span>
                ) : null}
              </li>
            ))}
          </ul>
          {recipe.cookware.length > 0 ? (
            <>
              <h2 className="h2 spaced">Cookware</h2>
              <ul className="cooks">
                {recipe.cookware.map((item, index) => (
                  <li className="cook" key={`${item}-${index}`}>
                    {item}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </aside>
        <section className="panel" aria-labelledby="method-heading">
          <h2 className="h2" id="method-heading">
            Method
          </h2>
          <ol className="steps">
            {recipe.steps.map((tokens, index) => (
              <li className="step" key={index}>
                <span className="num">
                  <span className="sr-only">Step </span>
                  {index + 1}
                </span>
                <Step tokens={tokens} />
              </li>
            ))}
          </ol>
          {recipe.logs.length > 0 ? (
            <div className="logs">
              <h2 className="h2">Cooking log</h2>
              {recipe.logs.map((entry, index) => (
                <div className="log" key={index}>
                  <span className="d">{entry.date}</span> — {entry.note}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </section>
  );
}

/* eslint-enable tailwindcss/no-custom-classname -- the widget's classes are defined in src/views/styles.ts, not in a CSS file. */
