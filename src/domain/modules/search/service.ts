/**
 * @packageDocumentation
 *
 * Keeps the recipe embeddings current without making anyone wait. A recipe is
 * embedded in the background right after it is written, a bounded backfill
 * embeds any recipe that has none yet, and a pass over the Drive folder embeds
 * what is new or changed. Each ends by updating the stored similar lists, which
 * is what makes the recipe page's "Find similar" row a single cheap read.
 */

import { parseRecipe, recipeDisplayName } from '@/domain/pure/cooklang';
import { mapSequentially } from '@/domain/pure/async';
import { buildEmbeddingText, embedText } from '@/domain/pure/search/embeddings';
import {
  SIMILAR_COUNT,
  serializeSimilar,
  updateSimilarLists,
} from '@/domain/pure/search/similar';
import type { EmbeddingRepository } from './repository';
import type { EmbeddingRow, SearchFile } from './model';
import type {
  EmbeddingWrites,
  SearchFiles,
  SearchRuntime,
  UnembeddedRecipes,
} from './ports';

/** What bringing one file's cached embedding up to date involved. */
type EmbeddingOutcome = 'current' | 'adopted-timestamp' | 'embedded';

/** What the embedding helpers reach out to. */
interface EmbeddingTools {
  readonly writes: EmbeddingWrites;
  readonly files: SearchFiles;
  readonly runtime: SearchRuntime;
}

/** Embed one recipe's source and store the vector (no similar-list refresh). */
async function embedAndStore(
  tools: Pick<EmbeddingTools, 'writes' | 'runtime'>,
  userId: number,
  driveFileId: string,
  name: string,
  source: string,
  modifiedTime: string | null,
): Promise<void> {
  const vector = await embedText(
    tools.runtime.env(),
    buildEmbeddingText(parseRecipe(source, name)),
  );
  await tools.writes.store({
    user_id: userId,
    drive_file_id: driveFileId,
    title: recipeDisplayName(name),
    modified_time: modifiedTime,
    vector: JSON.stringify(vector),
  });
}

/**
 * Bring one file's cached embedding up to date: nothing when it already is,
 * adopt Drive's timestamp when the vector was made at write time, otherwise
 * read the file and embed it afresh.
 */
async function refreshEmbedding(
  tools: EmbeddingTools,
  userId: number,
  token: string,
  file: SearchFile,
  cached: EmbeddingRow | undefined,
): Promise<EmbeddingOutcome> {
  if (cached?.modified_time === (file.modifiedTime ?? null)) {
    return 'current';
  }
  if (cached?.modified_time === null && file.modifiedTime) {
    await tools.writes.store({
      user_id: userId,
      drive_file_id: file.id,
      title: cached.title,
      modified_time: file.modifiedTime,
      vector: cached.vector,
    });
    return 'adopted-timestamp';
  }
  const source = await tools.files.read(file.id, token);
  await embedAndStore(
    tools,
    userId,
    file.id,
    file.name,
    source,
    file.modifiedTime ?? null,
  );
  return 'embedded';
}

/** The embeddings of the people who use the app. */
export class SearchService {
  /**
   * @param repository - the embeddings table
   * @param writes - the writes that also touch the recipes cache
   * @param files - the recipe files in Drive
   * @param missing - the cached recipes that have no embedding
   * @param runtime - the platform
   */
  constructor(
    private readonly repository: Pick<
      EmbeddingRepository,
      'list' | 'saveSimilarLists'
    >,
    readonly writes: EmbeddingWrites,
    readonly files: SearchFiles,
    readonly missing: UnembeddedRecipes,
    readonly runtime: SearchRuntime,
  ) {}

  /** All cached embeddings for a person. */
  async list(userId: number): Promise<readonly EmbeddingRow[]> {
    return this.repository.list(userId);
  }

  /** Turn a search query into an embedding vector. */
  async embedQuery(text: string): Promise<readonly number[]> {
    return embedText(this.runtime.env(), text);
  }

  /**
   * Bring the stored similar lists up to date after the embeddings of
   * `changedIds` were added or changed (or, with none given, after recipes were
   * removed). Only the lists that can have changed are worked out and only those
   * that did change are written, so a refresh after one saved recipe costs one
   * read of the vectors and a handful of comparisons per recipe, not a
   * comparison of every pair. Call whenever embeddings are added, changed or
   * removed.
   */
  async refreshSimilarLists(
    userId: number,
    changedIds: readonly string[] = [],
  ): Promise<void> {
    const rows = await this.repository.list(userId);
    const lists = updateSimilarLists(rows, changedIds, SIMILAR_COUNT);
    const byId = new Map(rows.map((row) => [row.drive_file_id, row]));
    const changed = new Map(
      [...lists].flatMap(([id, list]) => {
        const next = serializeSimilar(list);
        return next === byId.get(id)?.similar ? [] : [[id, next] as const];
      }),
    );
    if (changed.size > 0) {
      await this.repository.saveSimilarLists(userId, changed);
    }
  }

  /**
   * Embed a just-written recipe and update the similar lists it affects.
   * @param modifiedTime - Drive's timestamp for the file, when known
   */
  async embedRecipe(
    userId: number,
    driveFileId: string,
    name: string,
    source: string,
    modifiedTime: string | null = null,
  ): Promise<void> {
    await embedAndStore(this, userId, driveFileId, name, source, modifiedTime);
    await this.refreshSimilarLists(userId, [driveFileId]);
  }

  /**
   * Embed a just-written recipe after the response, so "find similar" stays
   * current without making the write (or the next page view) wait.
   */
  embedInBackground(
    userId: number,
    driveFileId: string,
    name: string,
    source: string,
    modifiedTime: string | null = null,
  ): void {
    this.runtime.background(
      this.embedRecipe(userId, driveFileId, name, source, modifiedTime),
    );
  }

  /**
   * Embed up to `limit` cached recipes that have no embedding yet, then refresh
   * the similar lists. Bounded so one request stays within the Worker's limits;
   * call it again to continue. Returns how many were embedded.
   */
  async backfill(userId: number, limit = 20): Promise<number> {
    const missing = await this.missing.list(userId, limit);
    await mapSequentially(missing, async (r) =>
      embedAndStore(
        this,
        userId,
        r.drive_file_id,
        r.name,
        r.source,
        r.modified_time,
      ),
    );
    if (missing.length > 0) {
      await this.refreshSimilarLists(
        userId,
        missing.map((r) => r.drive_file_id),
      );
    }
    return missing.length;
  }

  /**
   * Ensure every recipe in the folder has a current cached embedding (embedding
   * any that are new or changed), prune stale rows, and return all rows. Lazy:
   * the first call embeds everything, later calls hit the cache and only
   * re-embed files whose Drive `modifiedTime` has moved on.
   */
  async ensureEmbeddings(
    userId: number,
    files: readonly SearchFile[],
    token: string,
  ): Promise<readonly EmbeddingRow[]> {
    const existing = await this.repository.list(userId);
    const byId = new Map(existing.map((r) => [r.drive_file_id, r]));
    const outcomes = await mapSequentially(files, async (file) =>
      refreshEmbedding(this, userId, token, file, byId.get(file.id)),
    );
    const fileIds = new Set(files.map((f) => f.id));
    const stale = existing.some((r) => !fileIds.has(r.drive_file_id));
    await this.writes.prune(
      userId,
      files.map((f) => f.id),
    );
    if (outcomes.includes('embedded') || stale) {
      const embeddedIds = files.flatMap((file, index) =>
        outcomes[index] === 'embedded' ? [file.id] : [],
      );
      await this.refreshSimilarLists(userId, embeddedIds);
    }
    return this.repository.list(userId);
  }
}
