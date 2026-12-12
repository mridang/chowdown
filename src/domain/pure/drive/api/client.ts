/**
 * @packageDocumentation
 *
 * A thin Google Drive v3 client for one access token. The JSON listing reads go
 * through {@link JsonClient} and decode into {@link DriveFileListResponse}.
 * Reading, creating and overwriting file content are raw or multipart requests,
 * so they use direct fetches instead. The client knows nothing about what the
 * app stores: the "Recipes" folder and `.cook` files are the domain's concern,
 * and the caller passes in the names and ids it needs.
 *
 * Under `drive.file` the app only ever sees files it created or the user opened
 * through it, so {@link DriveClient.ensureFolder} creating the folder is what
 * makes the whole folder listable with the user's own token.
 */

import { JsonClient } from '@/domain/pure/client';

import {
  DriveFileListResponseSchema,
  DriveFileSchema,
} from '@/domain/pure/drive/api/models';
import type {
  DriveFile,
  DriveFileListResponse,
} from '@/domain/pure/drive/api/models';

/** Matches a string made only of letters, digits, `_` and `-`, the shape of a Drive file id. */
const START_WORD_HYPHEN_PLUS_END = /^[\w-]+$/u;

/** Base address of the Drive metadata API. */
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
/** Base address of the Drive upload API. */
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
/** The media type Drive gives folders. */
const FOLDER_MIME = 'application/vnd.google-apps.folder';
/** The most listing pages read for one query, at 1000 files a page. */
const MAX_LIST_PAGES = 20;

/**
 * Whether `id` is shaped like a Drive file id: a non-empty run of letters,
 * digits, `_` and `-`. Call it on any id that came from a URL before the id goes
 * into a Drive query, since the check keeps quotes and spaces out of the query.
 *
 * @param id - The candidate id.
 * @returns `true` when the id has only the allowed characters.
 */
export function isDriveFileId(id: string): boolean {
  return START_WORD_HYPHEN_PLUS_END.test(id);
}

/**
 * Escape a value for use inside a single-quoted Drive query string.
 *
 * @param value - The raw text.
 * @returns The text with backslashes and single quotes escaped.
 */
function quoted(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", String.raw`\'`);
}

/**
 * Throw unless `id` is shaped like a Drive file id.
 *
 * @param id - The candidate id.
 * @throws When the id has characters a Drive file id never has.
 */
function requireFileId(id: string): void {
  if (!isDriveFileId(id)) {
    throw new Error(`Not a Drive file id: ${JSON.stringify(id)}`);
  }
}

/**
 * A Google Drive v3 client for one access token. Build one per token, and in
 * tests pass a `fetcher` in place of the global `fetch`. The client holds no app
 * or domain knowledge: each method takes the folder id, file id or name it acts on.
 */
export class DriveClient {
  readonly #accessToken: string;
  readonly #fetch: typeof fetch;
  readonly #http: JsonClient;

  /**
   * Create a client for one access token. Each listing read passes an absolute
   * endpoint as the request path, so the JSON client's base is empty.
   *
   * @param accessToken - A bearer token with Drive access, such as a `drive.file` token.
   * @param fetcher - Replaces the global `fetch`, for tests.
   */
  constructor(accessToken: string, fetcher?: typeof fetch) {
    this.#accessToken = accessToken;
    // Resolve the global fetch lazily so a test that swaps it still takes effect.
    this.#fetch = fetcher ?? (async (input, init) => fetch(input, init));
    this.#http = new JsonClient('', this.#fetch);
  }

  /** The `Authorization` header value for the access token. */
  get #auth(): string {
    return `Bearer ${this.#accessToken}`;
  }

  /**
   * Send one GET to the Drive files endpoint with `query` and return the decoded
   * page. Throws on a non-2xx answer or a body that does not match the listing model.
   */
  async #list(
    query: Readonly<Record<string, string>>,
  ): Promise<DriveFileListResponse> {
    const result = await this.#http.request(
      {
        path: `${DRIVE_API}/files`,
        query,
        init: { headers: { Authorization: this.#auth } },
      },
      DriveFileListResponseSchema,
    );
    if (!result.ok) {
      throw new Error(`Drive list -> ${result.status ?? '?'} ${result.raw}`);
    }
    return result.value;
  }

  /**
   * Return the id of the folder called `name`, creating the folder when none
   * exists. The search skips trashed items and anything that is not a folder.
   * Under `drive.file` only folders this app created are visible, so a hit is
   * always one of ours and never an unrelated folder the user owns. Backslashes and
   * single quotes in the name are escaped before it goes into the search query.
   *
   * @param name - The folder name.
   * @returns The id of the existing or newly created folder.
   * @throws When the create call fails or its answer carries no id.
   */
  async ensureFolder(name: string): Promise<string> {
    const listing = await this.#list({
      q: `name='${quoted(name)}' and mimeType='${FOLDER_MIME}' and trashed=false`,
      fields: 'files(id,name)',
      spaces: 'drive',
    });
    const existing = listing.files?.at(0);
    if (existing) {
      return existing.id;
    }
    const response = await this.#fetch(`${DRIVE_API}/files?fields=id`, {
      method: 'POST',
      headers: {
        Authorization: this.#auth,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name, mimeType: FOLDER_MIME }),
    });
    if (!response.ok) {
      throw new Error(
        `Create folder failed: ${response.status} ${await response.text()}`,
      );
    }
    const created: unknown = await response.json();
    const id: unknown =
      typeof created === 'object' && created !== null && 'id' in created
        ? created.id
        : undefined;
    if (typeof id !== 'string') {
      throw new TypeError('Create folder failed: no folder id in the answer');
    }
    return id;
  }

  /**
   * List the files directly inside a folder, with their creation and
   * modification times. Reads up to 20 pages of 1000 files each, so a folder of
   * up to 20,000 files is read in full.
   *
   * @param folderId - The id of the folder to list.
   * @returns The files directly inside the folder, sorted by name.
   * @throws When the folder has more pages than the limit, because a partial list would make the rest look deleted.
   */
  async listFiles(folderId: string): Promise<readonly DriveFile[]> {
    return this.#listPages(`'${folderId}' in parents and trashed=false`);
  }

  /**
   * Every file matching the Drive query `q`, reading page after page until Drive
   * reports no next page, and throwing when {@link MAX_LIST_PAGES} pages are not enough.
   */
  async #listPages(
    q: string,
    pageToken?: string,
    page = 0,
  ): Promise<readonly DriveFile[]> {
    const listing = await this.#list({
      q,
      fields: 'nextPageToken,files(id,name,modifiedTime,createdTime)',
      pageSize: '1000',
      orderBy: 'name',
      ...(pageToken ? { pageToken } : {}),
    });
    const files = listing.files ?? [];
    const next = listing.nextPageToken;
    if (!next) {
      return files;
    }
    if (page + 1 >= MAX_LIST_PAGES) {
      throw new Error(`Drive list has more than ${MAX_LIST_PAGES} pages`);
    }
    return [...files, ...(await this.#listPages(q, next, page + 1))];
  }

  /**
   * Read a file's content as text. This is a media download sent as a direct
   * fetch. The id goes into the URL as given, and the method throws for
   * an id that {@link isDriveFileId} refuses.
   *
   * @param fileId - The Drive id of the file.
   * @returns The raw text of the file.
   * @throws On a non-2xx answer.
   */
  async getContent(fileId: string): Promise<string> {
    requireFileId(fileId);
    const response = await this.#fetch(
      `${DRIVE_API}/files/${fileId}?alt=media`,
      {
        headers: { Authorization: this.#auth },
      },
    );
    if (!response.ok) {
      throw new Error(
        `Drive GET /files/${fileId} -> ${response.status} ${await response.text()}`,
      );
    }
    return response.text();
  }

  /**
   * Create a file in a folder with a multipart upload. The body carries the file
   * metadata (name, MIME type and parent folder) followed by the content, and is
   * sent as a direct fetch. The JSON answer is decoded with {@link DriveFileSchema}.
   *
   * @param params - The parent folder id, the file name, its MIME type and its text content.
   * @returns The created file.
   * @throws On a non-2xx answer or an answer with no file in it.
   */
  async createFile(
    params: Readonly<{
      parentId: string;
      name: string;
      mimeType: string;
      content: string;
    }>,
  ): Promise<DriveFile> {
    // Random, so file content can never contain it and cut the upload short.
    const boundary = `chowdown-${crypto.randomUUID()}`;
    const metadata = {
      name: params.name,
      mimeType: params.mimeType,
      parents: [params.parentId],
    };
    const body =
      `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${params.mimeType}; charset=UTF-8\r\n\r\n` +
      `${params.content}\r\n` +
      `--${boundary}--`;
    const response = await this.#fetch(
      `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime`,
      {
        method: 'POST',
        headers: {
          Authorization: this.#auth,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );
    if (!response.ok) {
      throw new Error(
        `Create file failed: ${response.status} ${await response.text()}`,
      );
    }
    const decoded = DriveFileSchema.safeParse(await response.json());
    if (!decoded.success) {
      throw new Error('Create file failed: no file in the answer');
    }
    return decoded.data;
  }

  /**
   * Replace a file's content with a media upload (PATCH). Only the content
   * changes, and the file keeps its name and folder. The id goes into the URL as
   * given, so the method throws for an id that {@link isDriveFileId} refuses.
   *
   * @param fileId - The Drive id of the file.
   * @param content - The new content.
   * @param contentType - The MIME type of `content`. Defaults to plain UTF-8 text.
   * @throws On a non-2xx answer.
   */
  async updateContent(
    fileId: string,
    content: string,
    contentType = 'text/plain; charset=UTF-8',
  ): Promise<void> {
    requireFileId(fileId);
    const response = await this.#fetch(
      `${DRIVE_UPLOAD}/files/${fileId}?uploadType=media&fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: this.#auth,
          'Content-Type': contentType,
        },
        body: content,
      },
    );
    if (!response.ok) {
      throw new Error(
        `Update file failed: ${response.status} ${await response.text()}`,
      );
    }
  }

  /**
   * Move a file to the Drive trash. This is not a permanent delete, so the user
   * can still restore the file from Drive for about 30 days. A file that is
   * already gone returns `'missing'`, which makes deleting twice harmless. Any
   * other failure throws, as does an id that {@link isDriveFileId} refuses.
   *
   * @param fileId - The Drive id of the file.
   * @returns `'trashed'` when the file moved to the trash, or `'missing'` when Drive answers 404.
   * @throws On any non-2xx answer other than 404.
   */
  async trashFile(fileId: string): Promise<'trashed' | 'missing'> {
    requireFileId(fileId);
    const response = await this.#fetch(
      `${DRIVE_API}/files/${fileId}?fields=id`,
      {
        method: 'PATCH',
        headers: {
          Authorization: this.#auth,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ trashed: true }),
      },
    );
    if (response.status === 404) {
      return 'missing';
    }
    if (!response.ok) {
      throw new Error(
        `Trash file failed: ${response.status} ${await response.text()}`,
      );
    }
    return 'trashed';
  }
}
