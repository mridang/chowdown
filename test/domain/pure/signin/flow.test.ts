import { describe, expect, it } from '@jest/globals';

import { SignInFlow } from '@/domain/pure/signin';

const flow = new SignInFlow();
const SIGN_IN_PURPOSE = 'signin';

/** A sample set of valid labels, as a caller would pass in (sign-in plus one extra). */
const PURPOSES = [SIGN_IN_PURPOSE, 'extra'];

describe('SignInFlow.freshState', () => {
  it.each(PURPOSES)(
    'names its purpose (%s) and is different every time',
    (purpose) => {
      const state = flow.freshState(purpose);
      expect(state).toMatch(
        new RegExp(String.raw`^${purpose}\.[0-9a-f-]{36}$`, 'u'),
      );
      expect(flow.freshState(purpose)).not.toBe(state);
    },
  );
});

describe('SignInFlow.purposeOf', () => {
  it.each(PURPOSES)('reads the purpose (%s) back out', (purpose) => {
    expect(flow.purposeOf(flow.freshState(purpose), PURPOSES)).toBe(purpose);
  });

  it('refuses anything that is not one of the valid labels', () => {
    expect(flow.purposeOf('', PURPOSES)).toBeUndefined();
    expect(flow.purposeOf(SIGN_IN_PURPOSE, PURPOSES)).toBeUndefined();
    expect(flow.purposeOf(`${SIGN_IN_PURPOSE}.`, PURPOSES)).toBeUndefined();
    expect(flow.purposeOf('admin.123', PURPOSES)).toBeUndefined();
    expect(
      flow.purposeOf('123e4567-e89b-12d3-a456-426614174000', PURPOSES),
    ).toBeUndefined();
  });
});

describe('SignInFlow.checkState', () => {
  it.each(PURPOSES)(
    'trusts a state that matches the cookie and names its purpose (%s)',
    (purpose) => {
      const state = flow.freshState(purpose);
      expect(flow.checkState(state, state, PURPOSES)).toEqual({
        ok: true,
        purpose,
      });
    },
  );

  it('stops when either side is missing', () => {
    const state = flow.freshState(SIGN_IN_PURPOSE);
    expect(flow.checkState(null, state, PURPOSES)).toEqual({
      ok: false,
    });
    expect(flow.checkState(state, undefined, PURPOSES)).toEqual({
      ok: false,
      claimed: SIGN_IN_PURPOSE,
    });
    expect(flow.checkState('', '', PURPOSES)).toEqual({
      ok: false,
    });
  });

  it('stops when the two differ, still reporting the label for the wording', () => {
    expect(
      flow.checkState(
        flow.freshState(SIGN_IN_PURPOSE),
        flow.freshState(SIGN_IN_PURPOSE),
        PURPOSES,
      ),
    ).toEqual({ ok: false, claimed: SIGN_IN_PURPOSE });
  });

  it('stops for a matching state that is not one of the valid labels', () => {
    expect(flow.checkState('admin.123', 'admin.123', PURPOSES)).toEqual({
      ok: false,
    });
  });
});
describe('SignInFlow.safeReturnPath', () => {
  it('allows a path on this site, with its query', () => {
    expect(flow.safeReturnPath('/oauth/authorize?client_id=x&state=y')).toBe(
      '/oauth/authorize?client_id=x&state=y',
    );
    expect(flow.safeReturnPath('/app')).toBe('/app');
  });

  it('refuses anything that could leave the site', () => {
    expect(flow.safeReturnPath('https://evil.example')).toBeUndefined();
    expect(flow.safeReturnPath('//evil.example')).toBeUndefined();
    expect(flow.safeReturnPath(String.raw`/\evil.example`)).toBeUndefined();
    // eslint-disable-next-line no-script-url -- the value is a javascript: URL on purpose, to prove it is refused
    expect(flow.safeReturnPath('javascript:alert(1)')).toBeUndefined();
  });

  it('refuses control characters and empty values', () => {
    expect(flow.safeReturnPath('/a\nb')).toBeUndefined();
    expect(flow.safeReturnPath('')).toBeUndefined();
    expect(flow.safeReturnPath(null)).toBeUndefined();

    expect(flow.safeReturnPath(undefined)).toBeUndefined();
  });
});
