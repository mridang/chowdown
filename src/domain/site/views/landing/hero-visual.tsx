import { CookFile } from './cook-file-view';
import { RenderedRecipe } from './rendered-recipe';
import type { ReactElement } from 'react';

import type { SampleRecipe } from './demo-recipes';

/**
 * The hero picture: the plain text file on one side and the finished recipe it
 * becomes on the other, which shows the whole idea of the product at a glance.
 */
export function HeroVisual({
  recipe,
}: Readonly<{ recipe: SampleRecipe }>): ReactElement {
  return (
    <div className="relative grid grid-cols-1 gap-4 sm:grid-cols-[1.1fr_1fr] sm:items-center sm:gap-0">
      <div className="sm:relative sm:z-10 sm:-mr-4">
        <CookFile recipe={recipe} />
      </div>
      <div className="sm:translate-y-10">
        <RenderedRecipe recipe={recipe} />
      </div>
    </div>
  );
}
