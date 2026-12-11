import { ClockIcon, ServingsIcon } from '@/components/icons';
import { WindowFrame } from '@/components/landing/window-frame';
import { Difficulty } from '@/components/ui/difficulty';
import { Eyebrow } from '@/components/ui/layout';
import { TintTile } from '@/components/ui/tint-tile';
import { duration, sentenceCase } from '@/domain/util/text';
import type { SampleRecipe } from '@/components/landing/demo-recipes';
import type { ReactElement } from 'react';

/** The same recipe as the Cooklang file beside it, rendered the way chowdown shows it. */
export function RenderedRecipe({
  recipe,
}: Readonly<{ recipe: SampleRecipe }>): ReactElement {
  return (
    <WindowFrame label={`${recipe.title} in Chowdown`}>
      <TintTile tone={recipe.tone} className="aspect-video" />
      <div className="p-5">
        <Eyebrow>
          {sentenceCase(recipe.cuisine)} · {sentenceCase(recipe.category)}
        </Eyebrow>
        <p className="mt-1.5 line-clamp-2 font-display text-xl leading-tight font-semibold">
          {recipe.title}
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted">
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon size="sm" />
            {duration(recipe.minutes)}
          </span>
          <Difficulty level={recipe.difficulty} />
          <span className="inline-flex items-center gap-1.5">
            <ServingsIcon size="sm" />
            Serves {recipe.servings}
          </span>
        </div>
      </div>
    </WindowFrame>
  );
}
