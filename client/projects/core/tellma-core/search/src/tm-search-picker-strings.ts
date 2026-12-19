// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The picker page's own English strings, under `tm.searchPicker` (spec 0030
// §17). The page registers them as its chunk first runs, so they ship with
// the page rather than with the search route. A locale pack's table holds
// their translations under the same keys.

/**
 * The picker page's English strings, under `tm.searchPicker`. Internal: the
 * picker page registers them.
 */
export const ɵTM_SEARCH_PICKER_STRINGS_EN = {
  // A multi-picker's footer action, with the selection's size.
  done: 'Done ({n, number})',
} as const satisfies TmStringTree;
