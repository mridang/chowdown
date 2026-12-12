import { describe, expect, it } from '@jest/globals';

import {
  MAX_METADATA_BYTES,
  createMetadataFetch,
} from '@/domain/modules/identity/client-metadata';

const DOCUMENT = 'https://client.example.com/client.json';

/** A fetch that answers every request with the same body and records nothing. */
function answering(body: string): typeof fetch {
  return async () => new Response(body, { status: 200 });
}

describe('the client metadata fetch', () => {
  it('refuses an address that is not https', async () => {
    const fetchResource = createMetadataFetch(answering('{}'));
    const response = await fetchResource(
      'http://client.example.com/client.json',
    );
    expect(response.status).toBe(400);
  });

  it('refuses an address that is an IP literal', async () => {
    const fetchResource = createMetadataFetch(answering('{}'));
    const response = await fetchResource('https://10.0.0.1/client.json');
    expect(response.status).toBe(400);
  });

  it('passes the answer through when the document is within the size limit', async () => {
    const fetchResource = createMetadataFetch(answering('{"a":1}'));
    const response = await fetchResource(DOCUMENT);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('{"a":1}');
  });

  it('answers 502 when the document is over the size limit', async () => {
    const fetchResource = createMetadataFetch(
      answering('x'.repeat(MAX_METADATA_BYTES + 1)),
    );
    const response = await fetchResource(DOCUMENT);
    expect(response.status).toBe(502);
  });

  it('asks for the document without following redirects', async () => {
    const seen: RequestInit[] = [];
    const fetchResource = createMetadataFetch(async (_url, init) => {
      seen.push(init ?? {});
      return new Response('{}', { status: 200 });
    });
    await fetchResource(DOCUMENT);
    expect(seen[0]?.redirect).toBe('manual');
  });
});
