/**
 * @packageDocumentation
 *
 * `log_cooking`. Everything the tool is lives here: what the catalogue says about
 * it, the arguments it accepts, and what it does when called.
 */

import { z } from 'zod';
import {
  cookedOn,
  editRecipe,
  label,
  withRecipe,
} from '@/domain/mcp/tools/recipe-support';
import {
  cardMeta,
  RECIPE_CARD_OUTPUT_SCHEMA,
  RECIPE_REFERENCE,
} from '@/domain/mcp/tools/schemas';
import { appendCookingLog } from '@/domain/pure/cooklang';
import {
  errorResult,
  McpTool,
  NOT_BLANK,
  textArg,
  writes,
} from '@/domain/mcp/kit';
import type { ToolContent, ToolContext } from '@/domain/mcp/tool-context';
import type {
  JsonSchema,
  ToolAnnotations,
  ToolArgs,
  ToolResult,
} from '@/domain/mcp/kit';

export class LogCookingTool extends McpTool<
  'log_cooking',
  ToolContext,
  ToolContent
> {
  readonly name = 'log_cooking';

  readonly title = 'Log a cook';

  readonly description =
    'Appends a dated cooking-log entry to a saved recipe: a note about a time it was cooked, such as what was changed and how it turned out. The entry is dated today unless `date` says otherwise. Each call adds a new entry.';

  readonly input = z
    .object({
      recipe: RECIPE_REFERENCE.describe(
        'The recipe to add the entry to: its name, or its id from a list result.',
      ),
      note: z
        .string()
        .min(1)
        .max(5000)
        .regex(new RegExp(NOT_BLANK, 'u'))
        .describe('What to record about this cook.'),
      date: z
        .string()
        .max(10)
        .regex(/^\d{4}-\d{2}-\d{2}$/u)
        .describe(
          'The day it was cooked, as YYYY-MM-DD, for a cook that was not today (default: today). Not in the future.',
        )
        .optional(),
    })
    .strict();

  override readonly outputSchema: JsonSchema = RECIPE_CARD_OUTPUT_SCHEMA;

  override readonly meta = cardMeta('Logging your cook…', 'Logged');

  readonly annotations: ToolAnnotations = writes();

  override async handle(
    args: ToolArgs,
    { user, services }: ToolContext,
  ): Promise<ToolResult<ToolContent>> {
    const ctx = await services.openDrive(user);
    return withRecipe(ctx, args['recipe'], 'recipe', 'write', async (file) => {
      const note = textArg(args['note']).trim();
      // The schema refuses a blank note; this keeps an empty line out of the
      // user's file even if a schema is ever loosened.
      if (!note) {
        return errorResult('What should the cooking-log entry say?');
      }
      const when = cookedOn(
        args['date'] === undefined ? undefined : textArg(args['date']),
        new Date(),
      );
      if (!when) {
        return errorResult(
          `\`date\` must be a real day that is not in the future, as YYYY-MM-DD; "${textArg(args['date'])}" is not. Nothing was changed.`,
        );
      }
      return editRecipe(
        ctx,
        file,
        (current) => ({ text: appendCookingLog(current, note, when) }),
        `Logged your note on "${label(file)}".`,
      );
    });
  }
}
