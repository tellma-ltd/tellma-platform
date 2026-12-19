// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Directive, input, type InputSignal } from '@angular/core';
import type { TmColumnPlan, TmPlanRow } from '@tellma/core';

// The base of the attention list cells: the three inputs the search page
// hands a column's display component (spec 0030 §2.2), the same as the
// search entry point's cell base. The cells keep their own copy so that this
// entry point, which My settings loads too, never reaches the search page's
// code through a static import.

/**
 * The base of an attention list cell: the cell's value, its row and its
 * column, as the search page hands them. Internal.
 */
@Directive()
export abstract class TmAttentionCell<V = unknown> {
  /** The cell's value: the column's value of the row. */
  readonly value: InputSignal<V> = input.required<V>();

  /** The row. */
  readonly row: InputSignal<TmPlanRow> = input.required<TmPlanRow>();

  /** The column; `undefined` in a tile. */
  readonly column: InputSignal<TmColumnPlan | undefined> = input<TmColumnPlan | undefined>(undefined);
}
