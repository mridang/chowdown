import { describe, expect, it } from '@jest/globals';

import { PruneOrphanEmbeddings } from '@/domain/workflows/prune-orphan-embeddings';
import { StoreEmbedding } from '@/domain/workflows/store-embedding';
import {
  stamps,
  vector,
  withRecipes,
} from '../../fixtures/db/embedded-recipes';

describe('PruneOrphanEmbeddings', () => {
  it('drops embeddings with no cached recipe and keeps the rest', async () => {
    const made = withRecipes('a');
    await new StoreEmbedding(made.db).run(vector('a'));
    made.raw.exec(
      "INSERT INTO embeddings (user_id, drive_file_id, title, vector) VALUES (1, 'orphan', 't', '[1]')",
    );
    await new PruneOrphanEmbeddings(made.db).run(1);
    expect(stamps(made)).toEqual({ a: true });
    expect(
      made.raw.prepare('SELECT drive_file_id FROM embeddings').all(),
    ).toEqual([{ drive_file_id: 'a' }]);
  });
});
