/**
 * @packageDocumentation
 *
 * A temporary facade: builds the favourites service. It is not in
 * `services.ts` yet because refreshing a recipe's cached copy still goes
 * through the recipe code, which reaches Drive through `facade/drive`, which
 * imports `services.ts`; wiring it there would be an import cycle. When the
 * recipe code becomes a module this moves into `services.ts` as
 * `services().favourites` and this file goes.
 */

import { runtime } from '@/lib/cloudflare';
import { getDatabase } from '@/domain/db/client';
import { getRecipeByFileId } from '@/domain/db/recipes';
import { isDriveConnected } from '@/domain/modules/drive';
import {
  FavouriteRepository,
  FavouriteService,
} from '@/domain/modules/favourites';
import { createKeyedQueue } from '@/domain/pure/async';
import { indexRecipeWrite } from '@/domain/recipe/tag-index';
import { services } from '@/domain/services';
import type { FavouriteFiles } from '@/domain/modules/favourites';

/** Orders the Drive updates for one recipe within this server instance. */
const fileUpdates = createKeyedQueue();

/** The favourites service of the current request. */
export function favourites(): FavouriteService {
  const db = getDatabase();
  const { drive, identity } = services();
  const files: FavouriteFiles = {
    accessToken: async (userId) => {
      const person = await identity.users.findById(userId);
      return person && isDriveConnected(person)
        ? drive.accessTokenFor(person)
        : null;
    },
    read: async (fileId, token) => drive.getFileContent(fileId, token),
    write: async (fileId, source, token) =>
      drive.updateRecipeFile(fileId, source, token),
    refresh: async (userId, fileId, source) => {
      const row = await getRecipeByFileId(db, userId, fileId);
      if (row) {
        // A one-line metadata change doesn't alter what the recipe means, so
        // skip re-embedding it.
        await indexRecipeWrite(db, userId, fileId, row.name, source, null, {
          embed: false,
        });
      }
    },
  };
  return new FavouriteService(new FavouriteRepository(db), files, {
    serialise: fileUpdates.run,
    background: (work) => {
      runtime.runInBackground(work);
    },
  });
}
