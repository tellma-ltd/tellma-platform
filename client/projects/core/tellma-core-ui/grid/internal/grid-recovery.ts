// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';

import { TM_UI_TRANSLATE, ɵtmRegisterUiStrings } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';

import type { ɵTmGridEditingCode, ɵTmGridRecoverySource } from './grid-core';

// The editable grid's way back from an editing chunk that failed to load
// while entity text waits for it: the text cannot be looked up without that
// chunk, so its cells stay pending and hold every save. It is a chunk of its
// own, which arrives with the deferred one, before anything has failed.

/** The recovery's English strings, under `gridRecovery`; a locale pack carries the same table. */
const STRINGS = {
  failed:
    'The editor didn’t load, so {count, plural, one {1 cell isn’t} other {# cells aren’t}} looked up yet.',
  retry: 'Retry',
  discard: 'Discard',
  discarded: '{count, plural, one {1 entry} other {# entries}} discarded',
};

/** The waits before each automatic attempt, in ms: three attempts, each after twice the wait before it. */
const WAITS: readonly number[] = [1000, 2000, 4000];

/** The attempts made in this document, so that no two ask for the same address. */
let asked = 0;

/** The editing code an attempt loaded under a new address, which every later attempt shares. */
let recovered: Promise<ɵTmGridEditingCode> | null = null;

/**
 * Loads the editing code again after a failed load. A browser keeps a
 * module's failure for the life of its document and answers a repeated
 * import from it, without a request, so the attempt asks for the file the
 * browser named under a new address: the server ignores the query. Where
 * the browser named no file (WebKit), or named one that is not the editing
 * code (a file it depends on), only a new document can load it, and the
 * attempt fails as before.
 *
 * @param error - The failed load's error.
 * @param load - The grid's own loader, for an error that names no file, such as a timeout.
 * @returns The editing code.
 */
export function ɵtmReloadEditingCode(
  error: unknown,
  load: () => Promise<ɵTmGridEditingCode>,
): Promise<ɵTmGridEditingCode> {
  if (recovered !== null) {
    return recovered;
  }
  const url = /https?:\/\/[^\s?]+\.m?js/.exec(String(error))?.[0];
  if (url === undefined) {
    return load();
  }
  return import(/* @vite-ignore */ `${url}?retry=${++asked}`).then(
    (code: Partial<ɵTmGridEditingCode>) => {
      if (code.ɵTmGridEditing === undefined || code.ɵTmGridStatusBar === undefined) {
        throw error;
      }
      recovered = Promise.resolve(code as ɵTmGridEditingCode);
      return recovered;
    },
  );
}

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
  protected readonly failedText = this.counted('gridRecovery.failed');
  /** What it says while an attempt runs or is to come. */
  protected readonly pendingText = this.counted('grid.cellErrors.pending');
  /** Retry's label. */
  protected readonly retryText = this.translate('gridRecovery.retry');
  /** Discard's label. */
  protected readonly discardText = this.translate('gridRecovery.discard');

  constructor() {
    ɵtmRegisterUiStrings('gridRecovery', STRINGS);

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
   * Drops the waiting text: each cell takes back the value the text
   * replaced, the first of several typed into one cell.
   */
  protected discard(): void {
    const core = this.core();
    // Read now: the count falls as each request settles.
    const discarded = this.translate('gridRecovery.discarded', { count: core.pendingCount() })();
    const before = new Map<string, unknown>();
    for (const { request, text, rowId, value } of core.deferredLabels()) {
      const cell = `${typeof rowId} ${rowId} ${request.columnId}`;
      if (request.context.signal.aborted) {
        continue; // undone: its cell already holds its earlier value
      }
      if (!before.has(cell)) {
        before.set(cell, value);
      }
      core.engine.clipboard.applyResolution(
        request.id,
        new Map([[text, { value: before.get(cell) }]]),
      );
    }
    core.deferredLabels.set([]);
    core.focus();
    // Replaces what the grid says of settled requests, which counts them as looked up.
    void this.announcer.announce(discarded, 'polite');
  }

  /** Makes one attempt; the grid ignores it while another load runs. */
  private attempt(): void {
    const core = this.core();
    const failure = untracked(core.editingFailure);
    this.attempts.update((count) => count + 1);
    core.loadEditing((load) => ɵtmReloadEditingCode(failure, load));
  }

  /** A string that counts the cells waiting. */
  private counted(key: string): () => string {
    return computed(() => this.translate(key, { count: this.core().pendingCount() })());
  }
}
