// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The grid's deferred chunk: the parts a first grid frame never shows, the
// context menu and the coarse-pointer selection handles. The view loads it
// with import() once the browser is idle after the first render, or at once
// when one of them is wanted sooner. No part imports the grid's own code
// other than its types, so the chunk shares nothing with the entry point.

import { ɵTmGridContextMenu } from './grid-context-menu';
import type { ɵTmGridDeferredParts } from './grid-view';
import { ɵTmGridTouchHandles } from './touch-handles';

/**
 * The parts, with the recovery of a failed editing load from a chunk of its
 * own, fetched right after this one: it has to be in memory before the
 * network fails, since that failure is what it recovers from.
 */
export async function ɵtmGridDeferredParts(): Promise<ɵTmGridDeferredParts> {
  const { ɵTmGridRecovery, ɵTM_GRID_RECOVERY_STRINGS_EN } = await import('./grid-recovery');
  return {
    contextMenu: ɵTmGridContextMenu,
    touchHandles: ɵTmGridTouchHandles,
    recovery: ɵTmGridRecovery,
    recoveryStrings: ɵTM_GRID_RECOVERY_STRINGS_EN,
  };
}
