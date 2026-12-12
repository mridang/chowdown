import { describe, expect, it } from '@jest/globals';

import { sessionIsCurrent } from '@/domain/pure/session-epoch';

describe('sessionIsCurrent', () => {
  it('honours a session only while the database holds the same epoch', () => {
    expect(sessionIsCurrent({ ep: 2 }, 2)).toBe(true);
    expect(sessionIsCurrent({ ep: 2 }, 3)).toBe(false);
  });

  it('treats a session issued before epochs existed as epoch 0', () => {
    expect(sessionIsCurrent({}, 0)).toBe(true);
    expect(sessionIsCurrent({}, 1)).toBe(false);
  });
});
