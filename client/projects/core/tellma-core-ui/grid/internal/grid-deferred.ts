// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The grid's deferred chunk: the parts a first grid frame never shows, the
// context menu, the coarse-pointer selection handles, and the status band an
// editable grid has until its editing code arrives. The view loads it with
// import() once the browser is idle after the first render, or at once when
// one of them is wanted sooner. No part imports the grid's own code other
// than its types, so the chunk shares nothing with the entry point.

import { NgComponentOutlet } from '@angular/common';
import { Component, effect, input, signal, type Type } from '@angular/core';

import { ɵTmGridContextMenu } from './grid-context-menu';
import type { ɵTmGridRecoverySource } from './grid-core';
import type { ɵtmReloading } from './grid-reload';
import type { ɵTmGridDeferredParts } from './grid-view';
import { ɵTmGridTouchHandles } from './touch-handles';

/** Loads the recovery's chunk, through the grid's own loader of lazy files, which it hands to the parts. */
let loadRecovery: () => Promise<typeof import('./grid-recovery')>;

/** The wait, in ms, before the band loads the editing code again itself, as the view waits when these parts failed. */
const RETRY = 4000;

/**
 * The status band until the editing code arrives: the recovery of a failed
 * load, from a chunk of its own. It asks for that chunk as it renders, which
 * only an editable grid's does, since the chunk has to be in memory before
 * the network fails. Opening a grid for editing asks for both files at once,
 * though, so both can fail: while entity text waits, it then loads the
 * editing code again itself every few seconds, and asks for its chunk again
 * after each failure. The other parts work without it.
 */
@Component({
  selector: 'tm-grid-recovery-band',
  imports: [NgComponentOutlet],
  template: `<ng-container *ngComponentOutlet="recovery(); inputs: { core: core() }" />`,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class ɵTmGridRecoveryBand {
  /** The grid whose editing code is still to come. */
  readonly core = input.required<ɵTmGridRecoverySource>();

  /** The recovery, once its chunk has arrived. */
  protected readonly recovery = signal<Type<unknown> | null>(null);

  constructor() {
    effect((onCleanup) => {
      const core = this.core();
      if (this.recovery() === null) {
        loadRecovery().then(
          (chunk) => this.recovery.set(chunk.ɵTmGridRecovery),
          () => undefined,
        );
        if (core.editingFailure() !== null && core.pendingCount() > 0) {
          // Its failure runs this effect again, and so does the recovery's arrival, which ends the wait.
          const retry = setTimeout(() => core.loadEditing(), RETRY);
          onCleanup(() => clearTimeout(retry));
        }
      }
    });
  }
}

/**
 * The parts.
 *
 * @param reloading - The grid's loader of lazy files, for the recovery's.
 * @returns The parts.
 */
export function ɵtmGridDeferredParts(reloading: typeof ɵtmReloading): ɵTmGridDeferredParts {
  loadRecovery = reloading(() => import('./grid-recovery'), 'ɵTmGridRecovery');
  return {
    contextMenu: ɵTmGridContextMenu,
    touchHandles: ɵTmGridTouchHandles,
    recovery: ɵTmGridRecoveryBand,
    recoveryStrings: () => loadRecovery().then((chunk) => chunk.ɵTM_GRID_RECOVERY_STRINGS_EN),
  };
}
