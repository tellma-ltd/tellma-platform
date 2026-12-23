// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { TM_UI_TRANSLATE, ɵtmRegisterUiStrings } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';

import type { ɵTmGridRecoverySource } from './grid-core';

// The editable grid's way back from an editing chunk that failed to load
// while entity text waits for it: the text cannot be looked up without that
// chunk, so its cells stay pending and hold every save. It is a chunk of its
// own, which an editable grid's band asks for before anything has failed.

/** The recovery's English strings, under `gridRecovery`; a locale pack carries the same table. */
export const ɵTM_GRID_RECOVERY_STRINGS_EN = {
  failed: 'The editor didn’t load, so the text you typed isn’t looked up yet.',
  retry: 'Retry',
  discard: 'Discard',
  discarded: 'Typed text discarded',
};

/** The waits before each automatic attempt, in ms: three attempts, each after twice the wait before it. */
const WAITS: readonly number[] = [1000, 2000, 4000];

/**
 * Loads the grid's editing code again while entity text waits for it: at
 * most three attempts, each after a longer wait, one at a time. Meanwhile
 * it says how many cells wait, and once every attempt has failed it offers
 * Retry, and Discard, which puts back the values the text replaced. The
 * typed text stays in its cells throughout. Fills the status band, whose
 * own bar comes with the code that failed.
 */
@Component({
  selector: 'tm-grid-recovery',
  imports: [TmButton],
  template: `
    @if (stalled()) {
      <!-- Every attempt failed: what is wrong, and the two ways on -->
      <span class="tm-grid-recovery__failed" role="alert">{{ failedText() }}</span>
      <button tmButton type="button" variant="ghost" size="sm" (click)="retry()">{{ retryText() }}</button>
      <button tmButton type="button" variant="ghost" size="sm" (click)="discard()">{{ discardText() }}</button>
    } @else if (waiting()) {
      <span role="status">{{ pendingText() }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-1);
      block-size: 100%;
      padding-inline: var(--space-2);
      font-family: var(--font-ui);
      font-size: var(--grid-status-font-size);
      color: var(--text-secondary);
    }

    .tm-grid-recovery__failed {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--error);
    }
  `,
})
export class ɵTmGridRecovery {
  private readonly translate = inject(TM_UI_TRANSLATE);
  private readonly announcer = inject(LiveAnnouncer);

  /** The grid whose editing code failed. */
  readonly core = input.required<ɵTmGridRecoverySource>();

  /** The automatic attempts made since the text began to wait, or since Retry. */
  private readonly attempts = signal(0);

  /** Whether entity text waits for the editing code; an undone commit no longer does. */
  protected readonly waiting = computed(
    () => this.core().deferredLabels().length > 0 && this.core().pendingCount() > 0,
  );
  /** Whether every automatic attempt has failed. */
  protected readonly stalled = computed(
    () =>
      this.waiting() &&
      this.core().editingFailure() !== null &&
      this.attempts() >= WAITS.length,
  );

  /** What the band says once every attempt has failed. */
  protected readonly failedText = this.translate('gridRecovery.failed');
  /** What it says while an attempt runs or is to come. */
  protected readonly pendingText = computed(() =>
    this.translate('grid.cellErrors.pending', { count: this.core().pendingCount() })(),
  );
  /** Retry's label. */
  protected readonly retryText = this.translate('gridRecovery.retry');
  /** Discard's label. */
  protected readonly discardText = this.translate('gridRecovery.discard');

  constructor() {
    ɵtmRegisterUiStrings('gridRecovery', ɵTM_GRID_RECOVERY_STRINGS_EN);

    // --- The next automatic attempt: each failure starts its wait, and text that no longer waits ends it ---
    effect((onCleanup) => {
      if (!this.waiting()) {
        this.attempts.set(0);
        return;
      }
      const wait = WAITS[untracked(this.attempts)];
      if (this.core().editingFailure() === null || wait === undefined) {
        return;
      }
      const timer = setTimeout(() => this.attempt(), wait);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** Starts the attempts over, the first at once. */
  protected retry(): void {
    this.attempts.set(0);
    this.attempt();
    this.core().focus();
  }

  /**
   * Drops the waiting text: each cell takes back the last value it held
   * that was not itself waiting text.
   */
  protected discard(): void {
    const core = this.core();
    const { model, clipboard } = core.engine;
    const cleared = (columnId: string): unknown =>
      model.columnAt(model.columnIndexOf(columnId))?.clearedValue;
    const before = new Map<string, unknown>();
    for (const { request, text, rowId, value } of core.deferredLabels()) {
      const cell = `${typeof rowId} ${rowId} ${request.columnId}`;
      if (request.context.signal.aborted) {
        continue; // undone: its cell already holds its earlier value
      }
      // A cell whose text still waits holds its cleared value, so a later text over one takes the first's.
      // Any other value came from an edit in between, which is what this text replaced.
      if (!before.has(cell) || !Object.is(value, cleared(request.columnId))) {
        before.set(cell, value);
      }
      clipboard.applyResolution(
        request.id,
        new Map([[text, { value: before.get(cell) }]]),
      );
    }
    core.deferredLabels.set([]);
    core.focus();
    // Replaces what the grid says of settled requests, which counts them as looked up.
    void this.announcer.announce(untracked(this.translate('gridRecovery.discarded')), 'polite');
  }

  /** Makes one attempt; the grid ignores it while another load runs. */
  private attempt(): void {
    this.attempts.update((count) => count + 1);
    this.core().loadEditing();
  }
}
