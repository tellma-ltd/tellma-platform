// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// A drill-through list's own row's English strings, under `tm.searchDrill`
// (spec 0034 §8.3, §8.4): its Open in and its chips. The row registers them
// as its chunk first runs, so they ship with it rather than with the search
// route. A locale pack's table holds their translations under the same keys.

/**
 * A drill-through list's own row's English strings, under `tm.searchDrill`.
 * Internal: the row registers them.
 */
export const ɵTM_SEARCH_DRILL_STRINGS_EN = {
  // The link to the entity's own search page.
  openIn: 'Open in {plural}',
  // The chips' group name, and the lead-in of the paths no chip states.
  filteredBy: 'Filtered by',
  // A tree member with its subtree.
  andBelow: '{name} and below',
  // A null value.
  none: '(None)',
} as const satisfies TmStringTree;
