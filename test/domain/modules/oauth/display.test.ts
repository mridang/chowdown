import { describe, expect, it } from '@jest/globals';

import {
  MAX_DISPLAY_NAME_LENGTH,
  NEUTRAL_CLIENT_NAME,
  clientIdentity,
  describeScopes,
  sanitiseDisplayName,
} from '@/domain/modules/oauth';
import { SCOPE_READ, SCOPE_TEXT, SCOPE_WRITE } from '@/domain/mcp/app';

describe('sanitiseDisplayName', () => {
  it('keeps an ordinary name', () => {
    expect(sanitiseDisplayName('Claude Desktop', 'x')).toBe('Claude Desktop');
  });

  it('strips bidi overrides and isolates', () => {
    // U+202E RIGHT-TO-LEFT OVERRIDE would make "Claude" read backwards.
    expect(sanitiseDisplayName('‮Claude‬', 'x')).toBe('Claude');
    expect(sanitiseDisplayName('Cl⁦au⁩de', 'x')).toBe('Claude');
  });

  it('strips zero-width characters, the BOM and tag characters', () => {
    expect(sanitiseDisplayName('Cl​aude‍﻿', 'x')).toBe('Claude');
    expect(sanitiseDisplayName('Claude\u{E0041}\u{E0042}', 'x')).toBe('Claude');
  });

  it('strips control characters', () => {
    expect(sanitiseDisplayName('Cla\u0000ude\u0007\u007F', 'x')).toBe('Claude');
  });

  it('collapses whitespace, line breaks included', () => {
    expect(sanitiseDisplayName('  Claude \n\n  Desktop\t', 'x')).toBe(
      'Claude Desktop',
    );
    expect(sanitiseDisplayName('A\u2028B\u2029C', 'x')).toBe('A B C');
  });

  it('normalises look-alike forms to the plain letters', () => {
    expect(sanitiseDisplayName('Ｃｌａｕｄｅ', 'x')).toBe('Claude');
  });

  it('caps the length without cutting a character in half', () => {
    const long = sanitiseDisplayName('x'.repeat(500), 'x');
    expect(long).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    const emoji = sanitiseDisplayName('\u{1F372}'.repeat(150), 'x');
    expect(emoji.match(/./gsu)).toHaveLength(MAX_DISPLAY_NAME_LENGTH);
    expect(emoji.includes('�')).toBe(false);
  });

  it('falls back when nothing readable is left or the input is not text', () => {
    expect(sanitiseDisplayName('', 'fallback')).toBe('fallback');
    expect(sanitiseDisplayName(' '.repeat(3), 'fallback')).toBe('fallback');
    expect(sanitiseDisplayName('​‮', 'fallback')).toBe('fallback');
    expect(sanitiseDisplayName(undefined, 'fallback')).toBe('fallback');
    expect(sanitiseDisplayName(42, 'fallback')).toBe('fallback');
  });

  it('leaves markup as text for the renderer to escape', () => {
    expect(sanitiseDisplayName('<img src=x onerror=alert(1)>', 'x')).toBe(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('has a neutral label for an unnamed app', () => {
    expect(NEUTRAL_CLIENT_NAME).toBe('An unnamed app');
  });
});

describe('clientIdentity', () => {
  it('identifies a metadata-document client by the host of its client_id', () => {
    expect(
      clientIdentity({
        clientId: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
        kind: 'cimd',
      }),
    ).toEqual({ kind: 'domain', domain: 'claude.ai' });
  });

  it('keeps a non-default port in the domain', () => {
    expect(
      clientIdentity({
        clientId: 'https://app.example:8443/c.json',
        kind: 'cimd',
      }),
    ).toEqual({ kind: 'domain', domain: 'app.example:8443' });
  });

  it('calls a registered client unverified', () => {
    expect(clientIdentity({ clientId: 'dcr_abc', kind: 'dcr' })).toEqual({
      kind: 'unverified',
    });
  });

  it('calls a metadata client with an unreadable id unverified', () => {
    expect(clientIdentity({ clientId: 'not a url', kind: 'cimd' })).toEqual({
      kind: 'unverified',
    });
  });
});

describe('describeScopes', () => {
  it('puts each scope in plain words and shows an unknown one as it is', () => {
    expect(describeScopes([SCOPE_READ, SCOPE_WRITE, 'other'])).toEqual([
      SCOPE_TEXT[SCOPE_READ],
      SCOPE_TEXT[SCOPE_WRITE],
      'other',
    ]);
  });
});
