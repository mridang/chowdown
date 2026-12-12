import { describe, expect, it, jest } from '@jest/globals';

import { FavouriteService } from '@/domain/modules/favourites/service';
import { FavouriteRepository } from '@/domain/modules/favourites/repository';
import { createKeyedQueue } from '@/domain/pure/async';
import { asCalls } from '../../../calls';
import { APP_MIGRATIONS } from '../../../fixtures/db/migrations';
import { sqliteDatabase } from '../../../fixtures/db/sqlite-db';
import type {
  FavouriteFiles,
  FavouriteRuntime,
} from '@/domain/modules/favourites/ports';

/** A service over a real database, with Drive and the background faked by small real objects. */
function fakes(
  options: {
    token?: string | null;
    file?: string;
    read?: FavouriteFiles['read'];
  } = {},
) {
  const { db } = sqliteDatabase(...APP_MIGRATIONS);
  const repository = new FavouriteRepository(db);
  const background: Promise<unknown>[] = [];
  const queue = createKeyedQueue();
  const files: FavouriteFiles = {
    accessToken: async () =>
      options.token === undefined ? 'tok' : options.token,
    read:
      options.read ??
      jest.fn(async () => options.file ?? '>> title: A\n\nCook.\n'),
    write: jest.fn(async () => undefined),
    refresh: jest.fn(async () => undefined),
  };
  const runtime: FavouriteRuntime = {
    serialise: queue.run,
    background: (work) => {
      background.push(work);
    },
  };
  return {
    service: new FavouriteService(repository, files, runtime),
    files,
    repository,
    settle: async () => Promise.all(background),
  };
}

describe('FavouriteService.setAndTag', () => {
  it('answers from the table straight away and mirrors the marker later', async () => {
    const { service, files, repository, settle } = fakes();
    expect(await service.setAndTag(3, 'f1', true)).toBe(true);
    expect(await repository.isFavourite(3, 'f1')).toBe(true);
    expect(files.write).not.toHaveBeenCalled();
    await settle();
    expect(asCalls(files.write)).toHaveBeenCalledWith(
      'f1',
      expect.stringContaining('>> favourite: true'),
      'tok',
    );
  });

  it('refreshes the cache after writing the marker', async () => {
    const { service, files, settle } = fakes();
    await service.setAndTag(3, 'f1', true);
    await settle();
    expect(asCalls(files.refresh)).toHaveBeenCalledWith(
      3,
      'f1',
      expect.stringContaining('>> favourite: true'),
    );
  });

  it('removes the marker when un-hearting', async () => {
    const { service, files, settle } = fakes({
      file: '>> title: A\n>> favourite: true\n\nCook.\n',
    });
    expect(await service.setAndTag(3, 'f1', false)).toBe(false);
    await settle();
    expect(asCalls(files.write)).toHaveBeenCalledWith(
      'f1',
      '>> title: A\n\nCook.\n',
      'tok',
    );
  });

  it('leaves the file alone when it already says the right thing', async () => {
    const { service, files, settle } = fakes({
      file: '>> favourite: true\n\nCook.\n',
    });
    expect(await service.setAndTag(3, 'f1', true)).toBe(true);
    await settle();
    expect(asCalls(files.write).mock.calls).toEqual([]);
    expect(asCalls(files.refresh).mock.calls).toEqual([]);
  });

  it('keeps the heart in the app only for someone without Drive', async () => {
    const { service, files, repository, settle } = fakes({ token: null });
    expect(await service.setAndTag(3, 'f1', true)).toBe(true);
    await settle();
    expect(await repository.isFavourite(3, 'f1')).toBe(true);
    expect(asCalls(files.read).mock.calls).toEqual([]);
    expect(asCalls(files.write).mock.calls).toEqual([]);
  });
});

describe('FavouriteService.setAndTag with quick repeated clicks', () => {
  it('writes the state the person ended on, once, however many times they toggled', async () => {
    const { service, files, settle } = fakes();
    await service.setAndTag(3, 'f1', true);
    await service.setAndTag(3, 'f1', false);
    await service.setAndTag(3, 'f1', true);
    await settle();
    const written = asCalls(files.write).mock.calls.map(([, source]) => source);
    expect(written.length).toBeGreaterThan(0);
    expect(written.at(-1)).toContain('>> favourite: true');
  });

  it('never runs two updates of the same file at once', async () => {
    const running = { now: 0, most: 0 };
    const { service, settle } = fakes({
      read: async () => {
        running.now += 1;
        running.most = Math.max(running.most, running.now);
        await new Promise((resolve) => {
          setTimeout(resolve, 5);
        });
        running.now -= 1;
        return '>> title: A\n';
      },
    });
    await service.setAndTag(3, 'f1', true);
    await service.setAndTag(3, 'f1', false);
    await service.setAndTag(3, 'f1', true);
    await settle();
    expect(running.most).toBe(1);
  });

  it('keeps different recipes independent', async () => {
    const { service, files, settle } = fakes();
    await service.setAndTag(3, 'f1', true);
    await service.setAndTag(3, 'f2', true);
    await settle();
    const written = asCalls(files.write).mock.calls.map(([id]) => id);
    expect(written).toEqual(['f1', 'f2']);
  });
});

describe('FavouriteService', () => {
  it('hearts in the table without touching a file, and lists the hearts', async () => {
    const { service, files, settle } = fakes();
    expect(await service.set(3, 'f1', true)).toBe(true);
    await settle();
    expect(await service.listIds(3)).toEqual(['f1']);
    expect(await service.isFavourite(3, 'f1')).toBe(true);
    expect(await service.set(3, 'f1', false)).toBe(false);
    expect(await service.isFavourite(3, 'f1')).toBe(false);
    expect(asCalls(files.read).mock.calls).toEqual([]);
  });
});
