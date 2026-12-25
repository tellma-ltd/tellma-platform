// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmColumnPreference, TmJson, TmJsonObject, TmSearchQuery } from '@tellma/core';

import { tmSearchOneValue } from './tm-search-model';

// How the search page reads the arguments of its page actions without a
// control of their own, `search.query` and `search.set-columns` (spec 0030
// §19). An agent or a test invokes them, never the page's first frame, so
// the reading loads in a chunk of its own with the first such invocation.

/**
 * The query patch `search.query`'s arguments name: each known member of
 * its type, the rest left out. Internal: the search host's page action
 * reads its arguments with it.
 *
 * @param args - The arguments.
 * @returns The patch.
 */
export function ɵtmSearchQueryPatch(args: TmJson): Partial<TmSearchQuery> {
  const given = (typeof args === 'object' && args !== null && !Array.isArray(args) ? args : {}) as TmJsonObject;
  const patch: { -readonly [K in keyof TmSearchQuery]?: TmSearchQuery[K] } = {};
  const text = (name: 'q' | 'tab' | 'filter' | 'order'): void => {
    if (typeof given[name] === 'string') {
      patch[name] = given[name];
    }
  };
  const record = (name: 'columnFilters' | 'custom'): void => {
    const value = given[name];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      patch[name] = Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    }
  };
  text('q');
  text('tab');
  text('filter');
  text('order');
  record('columnFilters');
  record('custom');
  if (typeof given['inactive'] === 'boolean') {
    patch.inactive = given['inactive'];
  }
  if (typeof given['page'] === 'number' && Number.isInteger(given['page']) && given['page'] >= 1) {
    patch.page = given['page'];
  }
  return patch;
}

/**
 * The columns `search.set-columns`'s arguments name: each column key and
 * each expression that is one value with no parameter, as the column
 * editor's form takes them; the rest left out. Internal: the search host's
 * page action reads its arguments with it.
 *
 * @param args - The arguments.
 * @returns The columns, as a preference stores them.
 */
export function ɵtmSearchColumnsArgs(args: TmJson): readonly TmColumnPreference[] {
  const given = typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as TmJsonObject)['columns'] : undefined;
  return (Array.isArray(given) ? given : []).filter(
    (entry): entry is TmColumnPreference =>
      (typeof entry === 'string' && entry !== '') ||
      (typeof entry === 'object' &&
        entry !== null &&
        !Array.isArray(entry) &&
        typeof entry['expression'] === 'string' &&
        entry['expression'].trim() !== '' &&
        tmSearchOneValue(entry['expression'])),
  );
}
