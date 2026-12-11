// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT } from '@angular/common';
import { DestroyRef, effect, inject, signal, untracked, type Signal } from '@angular/core';
import { TM_NOW, TmApi, TmTelemetry } from '@tellma/core';

import { ɵtmTileBucket } from './tm-dashboard-context';
import type { TmTileModel } from './tm-dashboard-tile';
import type { TmWidgetRun } from './tm-widget-context';

// The grid's scheduler (spec 0035 §11.1), a chunk the grid loads once a
// tile refreshes on its own. A tile is due its interval after its last run
// ended, success or failure, so its runs never overlap. A due tile runs only
// while the document is visible, the API is online and the dashboard is not
// edited; when the three hold again, every overdue tile runs at once, in
// reading order. One timer waits for the earliest due tile, armed again
// after every run and every change of the conditions, on TM_NOW's clock.
// The built-in lists are never ticked, a denied tile has no body to tick,
// and a body that never reported a run is live, so only a forced refresh
// ticks it. Outside present mode the runs are background ones, which renew
// no session; while presenting, every run keeps the session alive (§11.2).

/** A tile as the scheduler reads it: the grid's tile component, or a test's stand-in. Internal. */
export interface ɵTmScheduledTile {
  /** What the grid resolved for the tile: its interval, and whether it is a list or denied. */
  readonly tile: Signal<TmTileModel>;
  /** The body's last reported run; `null` before it reports one. */
  readonly run: Signal<TmWidgetRun | null>;
  /** When the body's last run ended, in epoch milliseconds; `null` before one and while it waits. */
  readonly ɵendedAt: Signal<number | null>;
  /** Whether a run is asked for or under way. */
  readonly ɵrunning: Signal<boolean>;
  /**
   * Asks the body to read again.
   *
   * @param clear - Whether the body drops what it shows first.
   * @param background - Whether the read is a background one.
   */
  ɵtick(clear: boolean, background: boolean): void;
}

/** What the scheduler follows. Internal. */
export interface ɵTmScheduleSource {
  /** The tiles, in reading order. */
  readonly tiles: Signal<readonly ɵTmScheduledTile[]>;
  /** Whether the dashboard is edited, which holds every refresh. */
  readonly paused: Signal<boolean>;
  /** Whether the dashboard is presented, which makes every run a foreground one. */
  readonly presenting: Signal<boolean>;
  /** Whether the document is visible; by default the document's own visibility. */
  readonly visible?: Signal<boolean>;
}

/** A minute, in milliseconds. */
const MINUTE = 60_000;

/**
 * Whether the document is visible, as it changes; the listener ends with
 * the caller's injection context.
 *
 * @returns The visibility.
 */
function documentVisible(): Signal<boolean> {
  const document = inject(DOCUMENT);
  const visible = signal(document.visibilityState === 'visible');
  const changed = (): void => visible.set(document.visibilityState === 'visible');
  document.addEventListener('visibilitychange', changed);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', changed));
  return visible.asReadonly();
}

/**
 * Refreshes each tile with an interval when it is due, silently, while the
 * conditions hold. Call it in the grid's injection context; it ends with it.
 * Internal: the grid loads it.
 *
 * @param source - The tiles and the conditions.
 */
export function ɵtmScheduleTiles(source: ɵTmScheduleSource): void {
  const now = inject(TM_NOW);
  const online = inject(TmApi).online;
  const telemetry = inject(TmTelemetry);
  const visible = source.visible ?? documentVisible();
  // Bumped when the timer fires, so the schedule is read again at the new time.
  const wake = signal(0);
  effect((onCleanup) => {
    wake();
    // --- The conditions: a hidden tab, an offline API or an edit holds every refresh ---
    if (!visible() || !online() || source.paused()) {
      return;
    }
    const at = now();
    const due: ɵTmScheduledTile[] = [];
    let next = Number.POSITIVE_INFINITY;
    for (const tile of source.tiles()) {
      // --- Each tile's due time: its interval after its last run's end ---
      const { refreshMinutes, list, denied } = tile.tile();
      const ended = tile.ɵendedAt();
      if (refreshMinutes === null || list !== null || denied !== null || ended === null || tile.run() === null || tile.ɵrunning()) {
        continue;
      }
      const time = ended + refreshMinutes * MINUTE;
      if (time <= at) {
        due.push(tile);
      } else {
        next = Math.min(next, time);
      }
    }
    if (due.length > 0) {
      // --- Every overdue tile at once, in reading order; each one's run re-arms the schedule ---
      untracked(() => {
        const background = !source.presenting();
        for (const tile of due) {
          tile.ɵtick(false, background);
        }
        telemetry.event('tm.dashboard.refreshed', { trigger: 'auto', tiles: ɵtmTileBucket(due.length) });
      });
      return;
    }
    if (next !== Number.POSITIVE_INFINITY) {
      // --- One timer, to the earliest due time ---
      const timer = setTimeout(() => wake.update((count) => count + 1), next - at);
      onCleanup(() => clearTimeout(timer));
    }
  });
}
