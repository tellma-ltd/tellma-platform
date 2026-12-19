// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The access page's URL state (spec 0032 §4.9): By permission, the default
// tab, holds the pair as `?resource=acme.JournalEntry&action=Post`; By user
// holds `?tab=user&user=9`. The URL carries the shown tab's state only. A
// pair missing either half names none, and a user that is not a positive
// whole number names no one, so a hand-edited URL shows the empty tab
// rather than an error.

/** The access page's tabs: who holds a permission, or what a user can do. */
export type TmAccessPageTab = 'permission' | 'user';

/** What the access page shows, as its URL holds it. */
export interface TmAccessPageUrlState {
  /** The shown tab. */
  readonly tab: TmAccessPageTab;
  /** By permission's resource; `null` before a pick, and on By user. */
  readonly resource: string | null;
  /** By permission's action; `null` before a pick, and on By user. */
  readonly action: string | null;
  /** By user's user; `null` before a pick, and on By permission. */
  readonly user: number | null;
}

/** The access page's query parameters, as the route hands them to the page. */
export interface TmAccessPageQuery {
  /** The tab: `user` for By user, else By permission. */
  readonly tab?: string | undefined;
  /** By permission's resource. */
  readonly resource?: string | undefined;
  /** By permission's action. */
  readonly action?: string | undefined;
  /** By user's user id. */
  readonly user?: string | undefined;
}

/** A user id in a URL: a positive whole number with no sign, spaces or leading zero. */
const USER_ID = /^[1-9][0-9]{0,9}$/u;

/**
 * Reads the access page's state from its query parameters.
 *
 * @param query - The query parameters.
 * @returns The state.
 *
 * @example
 * ```ts
 * tmReadAccessPageUrl({ resource: 'acme.JournalEntry', action: 'Post' });
 * // { tab: 'permission', resource: 'acme.JournalEntry', action: 'Post', user: null }
 * ```
 */
export function tmReadAccessPageUrl(query: TmAccessPageQuery): TmAccessPageUrlState {
  if (query.tab === 'user') {
    const user = query.user !== undefined && USER_ID.test(query.user) ? Number(query.user) : null;
    return { tab: 'user', resource: null, action: null, user: user !== null && Number.isSafeInteger(user) ? user : null };
  }
  const resource = query.resource?.trim() ?? '';
  const action = query.action?.trim() ?? '';
  return resource === '' || action === '' ? { tab: 'permission', resource: null, action: null, user: null } : { tab: 'permission', resource, action, user: null };
}

/**
 * Writes the access page's state as its query parameters: the shown tab's
 * state only, and nothing for By permission before a pick.
 *
 * @param state - The state.
 * @returns The query parameters.
 *
 * @example
 * ```ts
 * tmWriteAccessPageUrl({ tab: 'user', resource: null, action: null, user: 9 }); // { tab: 'user', user: '9' }
 * ```
 */
export function tmWriteAccessPageUrl(state: TmAccessPageUrlState): Readonly<Record<string, string>> {
  if (state.tab === 'user') {
    return state.user === null ? { tab: 'user' } : { tab: 'user', user: String(state.user) };
  }
  return state.resource === null || state.action === null ? {} : { resource: state.resource, action: state.action };
}
