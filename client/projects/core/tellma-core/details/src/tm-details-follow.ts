// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { effect, type Injector, untracked } from '@angular/core';

import type { TmDetailsController } from './tm-details-controller';
import type { TmDetailsSource } from './tm-details-source';

// The follow of a source's `changes` (spec 0031 §3.1), in a chunk of its
// own that only a source with `changes` loads, beside its first read: a
// later value than the one the read reflects re-reads a landed record in
// view mode, and rebases an edit whose source can. A move while no record
// has landed stays pending, and is acted on once one lands, since the read
// in flight may have been answered before the move; so does a move under
// an edit whose source cannot rebase it, which re-reads once the record is
// back in view mode.

/**
 * Follows a source's `changes` for as long as the page shows that source.
 * Internal: the details controller loads it for a source with `changes`.
 *
 * @typeParam T - The record's type.
 * @param controller - The page's controller.
 * @param source - The source to follow.
 * @param first - The value the source showed as the page took it, which its first read reflects.
 * @param routedKey - The routed record's key.
 * @param injector - The page's injector, which ends the follow with the page.
 */
export function ɵtmDetailsFollow<T>(
  controller: TmDetailsController<T>,
  source: TmDetailsSource<T>,
  first: unknown,
  routedKey: () => string,
  injector: Injector,
): void {
  let watched = first;
  effect(
    () => {
      const value = source.changes?.();
      const record = controller.record();
      const landed = record?.landed() ?? false;
      const mode = record?.mode();
      untracked(() => {
        // --- Nothing to act on: another source took the page, no move, or no record of the routed key has landed ---
        if (controller.source() !== source || Object.is(watched, value) || record === null || !landed || record.key !== routedKey()) {
          return;
        }
        // --- An edit its source cannot rebase keeps the move pending until it ends ---
        const base = record.base();
        if (mode === 'edit' && (source.rebase === undefined || base === null)) {
          return;
        }
        watched = value;
        if (mode === 'view') {
          controller.refresh({ quiet: true });
          return;
        }
        // --- A new record has nothing stored to follow; an edit keeps its working copy over a new base (spec 0031 §9.1) ---
        // The record completes the new base, as it completes every read: the stored record omits null members, and a
        // working copy that lacked one would lose that member's field, so its editor would show read-only.
        const rebased = mode === 'edit' ? source.rebase!(base!) : null;
        if (rebased !== null) {
          record.ɵrebase(rebased);
        }
      });
    },
    { injector },
  );
}
