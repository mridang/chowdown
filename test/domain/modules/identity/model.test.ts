import { describe, expect, it } from '@jest/globals';

import {
  ENDED_SESSION_PATH,
  EXTRA_PURPOSES,
  GOOGLE_CALLBACK_PATH,
  LANDING_PATH,
  OAUTH_SCOPES,
  SIGN_IN_FAILED_PATH,
} from '@/domain/modules/identity';
import { SCOPE_READ, SCOPE_WRITE } from '@/domain/modules/oauth';

describe('the sign-in paths of the app', () => {
  it('sends Google back to the one callback path both asks share', () => {
    expect(GOOGLE_CALLBACK_PATH).toBe('/auth/callback');
  });

  it('lands people on the app and fails them to the home page with a flag', () => {
    expect(LANDING_PATH).toBe('/app');
    expect(SIGN_IN_FAILED_PATH).toBe('/?error=auth');
  });

  it('routes an ended session through the refresh route', () => {
    expect(ENDED_SESSION_PATH).toBe('/auth/refresh');
  });

  it('has connecting Drive as its one extra ask', () => {
    expect(EXTRA_PURPOSES).toEqual(['drive']);
  });

  it('hands out openid and the two scopes of the oauth module', () => {
    expect(OAUTH_SCOPES).toEqual(['openid', SCOPE_READ, SCOPE_WRITE]);
  });
});
