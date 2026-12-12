import { z } from 'zod';

import { APP_MIGRATIONS } from './migrations';
import { sqliteDatabase } from './sqlite-db';

/** A real database with recipes (and a user) to hang embeddings on. */
export function withRecipes(...ids: readonly string[]) {
  const made = sqliteDatabase(...APP_MIGRATIONS);
  made.raw.exec(
    "INSERT INTO users (id, google_sub, email, created_at, updated_at) VALUES (1, 's', 'a@b.c', 't', 't')",
  );
  const insert = made.raw.prepare(
    "INSERT INTO recipes (user_id, drive_file_id, name, source, first_opened_at, last_opened_at) VALUES (1, ?, ?, '', 't', 't')",
  );
  for (const id of ids) {
    insert.run(id, `${id}.cook`);
  }
  return made;
}

/** The `embedded_at` of each recipe, by Drive file id. */
export function stamps(made: ReturnType<typeof withRecipes>) {
  return Object.fromEntries(
    made.raw
      .prepare('SELECT drive_file_id, embedded_at FROM recipes')
      .all()
      .map((row): [string, boolean] => [
        z.string().parse(row['drive_file_id']),
        row['embedded_at'] !== null,
      ]),
  );
}

/** An embedding of recipe `id` for person 1. */
export const vector = (id: string) => ({
  user_id: 1,
  drive_file_id: id,
  title: id,
  modified_time: null,
  vector: '[1]',
});
