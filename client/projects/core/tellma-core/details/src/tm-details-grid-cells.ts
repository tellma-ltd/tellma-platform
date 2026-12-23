// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, type Signal, untracked } from '@angular/core';
import type { TmGrid } from '@tellma/core-ui/grid';

import type { TmDetailsCollectionRef, TmDetailsHeldCell } from './tm-details-context';

/**
 * What a child collection's grid holds back from Save, as its registration
 * carries it: the cells still being looked up, those holding rejected text,
 * the commit of its open editor and the reset as Cancel ends the edit.
 * Internal: every collection an editable grid renders spreads it into its
 * registration.
 *
 * @typeParam T - The row's type.
 * @param grid - The grid, once rendered.
 * @returns The registration's members.
 */
export function ɵtmGridCells<T>(grid: Signal<TmGrid<T> | undefined>): Pick<TmDetailsCollectionRef, 'pending' | 'invalid' | 'held' | 'commitEdit' | 'reset'> {
  // A row's id is the entity's, so the grid's plain id is a record id here.
  const held = computed(() => (grid()?.heldCells() ?? []) as readonly TmDetailsHeldCell[]);
  const pending = computed(() => grid()?.pendingCount() ?? 0);
  return { held, pending, invalid: computed(() => held().length - pending()), commitEdit: () => untracked(grid)?.commitEdit(), reset: () => untracked(grid)?.clearHistory() };
}
