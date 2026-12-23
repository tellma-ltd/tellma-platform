// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// A tree entity's own English strings on the search page, under
// `tm.searchTree`. The tree's model registers them as its chunk first runs,
// so they ship with the tree rather than with the search route. A locale
// pack's table holds their translations under the same keys.

/**
 * A tree entity's English strings on the search page, under
 * `tm.searchTree`. Internal: the tree's model registers them.
 */
export const ɵTM_SEARCH_TREE_STRINGS_EN = {
  // The toggle between the tree and the list.
  treeOrList: 'Tree or list',
  tree: 'Tree',
  list: 'List',
  // The notice of a tree too large to load at once.
  treeTooLarge: "This tree is too large to show at once, so it's shown as a list.",
  // A search tree's context rows: their words and the legend under the rows.
  ancestorOfMatch: '(ancestor of a match)',
  contextLegend: 'Grey rows are ancestors of matches.',
  // A browse tree's inactive rows, shown for the active rows under them.
  inactive: '(inactive)',
  inactiveLegend: 'Grey rows are inactive, shown for the active rows under them.',
  // A tree with no root the user may see.
  noRoots: 'No items are visible in this tree.',
  noRootsMessage: 'Try switching to List view to see the records available to you.',
  switchToList: 'Switch to List',
} as const satisfies TmStringTree;
