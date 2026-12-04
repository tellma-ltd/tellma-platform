// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The Export and Import controls' own English strings, under
// `tm.searchTransfer` (spec 0030 §13.2, §13.3). The controls register them
// as their chunk first runs, so they ship with the controls rather than with
// the search route. A locale pack's table holds their translations under the
// same keys.

/**
 * The Export and Import controls' English strings, under
 * `tm.searchTransfer`. Internal: the controls register them.
 */
export const ɵTM_SEARCH_TRANSFER_STRINGS_EN = {
  // The Export menu's items. The Export and Import buttons' own labels are the
  // search page's (tm.search.export, tm.search.import), which the buttons'
  // stand-ins show before this table loads.
  grid: 'Export grid',
  forImport: 'Export for import',
  template: 'Import template',
  // The Exporting… toast's progress line.
  received: '{size} received',
} as const satisfies TmStringTree;
