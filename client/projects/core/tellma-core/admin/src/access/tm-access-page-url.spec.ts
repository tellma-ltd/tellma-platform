// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmReadAccessPageUrl, tmWriteAccessPageUrl } from './tm-access-page-url';

// The access page's URL state: By permission's pair, By user's user, and
// the hand-edited URLs that name nothing, read and written back.

describe("the access page's URL state", () => {
  it('reads By permission, the default tab, with its pair', () => {
    expect(tmReadAccessPageUrl({})).toEqual({ tab: 'permission', resource: null, action: null, user: null });
    expect(tmReadAccessPageUrl({ resource: 'acme.JournalEntry', action: 'Post' })).toEqual({ tab: 'permission', resource: 'acme.JournalEntry', action: 'Post', user: null });
    expect(tmReadAccessPageUrl({ tab: 'permission', resource: ' acme.JournalEntry ', action: 'Post ' })).toEqual({
      tab: 'permission',
      resource: 'acme.JournalEntry',
      action: 'Post',
      user: null,
    });
  });

  it('names no pair when either half is missing or blank', () => {
    expect(tmReadAccessPageUrl({ resource: 'acme.JournalEntry' })).toEqual({ tab: 'permission', resource: null, action: null, user: null });
    expect(tmReadAccessPageUrl({ action: 'Post' })).toEqual({ tab: 'permission', resource: null, action: null, user: null });
    expect(tmReadAccessPageUrl({ resource: '  ', action: 'Post' })).toEqual({ tab: 'permission', resource: null, action: null, user: null });
  });

  it('reads By user with a positive whole user id, and no one otherwise', () => {
    expect(tmReadAccessPageUrl({ tab: 'user', user: '9' })).toEqual({ tab: 'user', resource: null, action: null, user: 9 });
    expect(tmReadAccessPageUrl({ tab: 'user' })).toEqual({ tab: 'user', resource: null, action: null, user: null });
    for (const user of ['0', '-3', '09', '1.5', 'nine', '99999999999', '']) {
      expect(tmReadAccessPageUrl({ tab: 'user', user }).user).toBeNull();
    }
    // By user ignores a pair the URL also holds.
    expect(tmReadAccessPageUrl({ tab: 'user', user: '9', resource: 'acme.JournalEntry', action: 'Post' })).toEqual({ tab: 'user', resource: null, action: null, user: 9 });
  });

  it("falls back to By permission for a tab it doesn't know", () => {
    expect(tmReadAccessPageUrl({ tab: 'roles', user: '9' })).toEqual({ tab: 'permission', resource: null, action: null, user: null });
  });

  it("writes the shown tab's state only", () => {
    expect(tmWriteAccessPageUrl({ tab: 'permission', resource: 'acme.JournalEntry', action: 'Post', user: 9 })).toEqual({ resource: 'acme.JournalEntry', action: 'Post' });
    expect(tmWriteAccessPageUrl({ tab: 'permission', resource: null, action: null, user: null })).toEqual({});
    expect(tmWriteAccessPageUrl({ tab: 'user', resource: 'acme.JournalEntry', action: 'Post', user: 9 })).toEqual({ tab: 'user', user: '9' });
    expect(tmWriteAccessPageUrl({ tab: 'user', resource: null, action: null, user: null })).toEqual({ tab: 'user' });
  });

  it('reads back what it writes', () => {
    for (const state of [
      { tab: 'permission', resource: 'acme.SalesInvoice', action: 'Save', user: null },
      { tab: 'user', resource: null, action: null, user: 42 },
    ] as const) {
      expect(tmReadAccessPageUrl(tmWriteAccessPageUrl(state))).toEqual(state);
    }
  });
});
