// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  type InputSignal,
  type InputSignalWithTransform,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { TmLocalization } from '@tellma/core';
import { TM_CELL_EDITOR_HOST, TM_NOW, TmL10n } from '@tellma/core-ui';
import type { TmCellEditor, TmCellEditorHost } from '@tellma/core-ui/contracts';
import { TmDateTimeField } from '@tellma/core-ui/date-time';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';

import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { type TmMembershipWindowValue, type TmWindowDraft, type TmWindowEnd, type TmWindowStart, tmWindowDraft, tmWindowWrites } from './tm-membership-window';

// The Period column's editor (spec 0032 §4.1): a small sub-form in the
// column's popup pane, Permanent or Time-limited, then Starts (Now or a
// date and time) and Ends (a duration or Custom, a second date and time),
// both in the display zone with its label always shown. It is a composite
// cell editor: it registers itself through the grid's cell-editor host and
// gives its own controls a host that keeps them, so none of them becomes
// the cell's editor. Its commit hands both bounds to the memberships grid,
// which writes them as one undo step; its own value is the new end, the
// column's member, so the grid's write of it after the commit changes
// nothing.

/** The host the editor's own controls register with: it keeps none of them. */
const KEEP_NONE: TmCellEditorHost = { register: () => undefined };

/** The durations' segments, in the order the editor offers them, with their labels' keys. */
const ENDS: readonly { readonly value: TmWindowEnd; readonly key: string }[] = [
  { value: '1h', key: 'hour1' },
  { value: '4h', key: 'hours4' },
  { value: '8h', key: 'hours8' },
  { value: '1d', key: 'day1' },
  { value: '1w', key: 'week1' },
  { value: 'custom', key: 'custom' },
];

/**
 * A role membership's window editor, the memberships grid's Period cell
 * editor: Permanent or Time-limited, Starts and Ends. Its commit writes
 * both bounds through `write`; its value is the end.
 *
 * @example
 * ```html
 * <tm-grid-column key="endsAt" [editorPopup]="{ minWidth: 360 }">
 *   <tm-membership-window-editor *tmGridEditor="let value; row as row; readonly as readonly"
 *     [startsAt]="row?.startsAt ?? null" [endsAt]="value" [readonly]="readonly" [write]="write(row)" />
 * </tm-grid-column>
 * ```
 */
@Component({
  selector: 'tm-membership-window-editor',
  imports: [TmDateTimeField, TmSegment, TmSegmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: TM_CELL_EDITOR_HOST, useValue: KEEP_NONE }],
  host: { class: 'tm-membership-window-editor' },
  styles: `
    :host {
      display: grid;
      gap: var(--space-3);
      padding: var(--space-3);
    }

    /* Starts and Ends: the row's name, then its choice, then its date and time under the choice. */
    .tm-membership-window-editor__row {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: var(--space-2) var(--space-3);
      align-items: center;
    }

    .tm-membership-window-editor__name {
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-membership-window-editor__field {
      grid-column: 2;
    }
  `,
  template: `
    <!-- Permanent or Time-limited -->
    <tm-segmented size="sm" [ariaLabel]="word('period')" [readonly]="readonly()" [value]="draft().limited ? 'limited' : 'permanent'" (valueChange)="limit($event)">
      <tm-segment value="permanent" [label]="word('permanent')" />
      <tm-segment value="limited" [label]="word('timeLimited')" />
    </tm-segmented>
    @if (draft().limited) {
      <!-- Starts: Now, or a date and time in the display zone -->
      <div class="tm-membership-window-editor__row">
        <span class="tm-membership-window-editor__name" aria-hidden="true">{{ word('starts') }}</span>
        <tm-segmented size="sm" [ariaLabel]="word('starts')" [readonly]="readonly()" [value]="draft().start" (valueChange)="startBy($event)">
          <tm-segment value="now" [label]="word('now')" />
          <tm-segment value="at" [label]="word('at')" />
        </tm-segmented>
        @if (draft().start === 'at') {
          <tm-date-time-field
            class="tm-membership-window-editor__field"
            size="sm"
            [dateLabel]="word('startDate')"
            [timeLabel]="word('startTime')"
            [readonly]="readonly()"
            [value]="draft().startsAt"
            (valueChange)="patch({ startsAt: $event })"
          />
        }
      </div>
      <!-- Ends: a duration after the start, or Custom's date and time -->
      <div class="tm-membership-window-editor__row">
        <span class="tm-membership-window-editor__name" aria-hidden="true">{{ word('ends') }}</span>
        <tm-segmented size="sm" [ariaLabel]="word('ends')" [readonly]="readonly()" [value]="draft().end" (valueChange)="endBy($event)">
          @for (end of ends; track end.value) {
            <tm-segment [value]="end.value" [label]="word(end.key)" />
          }
        </tm-segmented>
        @if (draft().end === 'custom') {
          <tm-date-time-field
            class="tm-membership-window-editor__field"
            size="sm"
            [dateLabel]="word('endDate')"
            [timeLabel]="word('endTime')"
            [readonly]="readonly()"
            [value]="draft().endsAt"
            (valueChange)="patch({ endsAt: $event })"
          />
        }
      </div>
    }
  `,
})
export class TmMembershipWindowEditor implements TmCellEditor<string | null> {
  readonly #l10n = inject(TmLocalization);
  readonly #format = inject(TmL10n);
  readonly #now = inject(TM_NOW);
  readonly #host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  /** The stored start, as the editor opened on it. */
  readonly startsAt: InputSignal<string | null> = input<string | null>(null);

  /** The stored end, the cell's value as the editor opened on it. */
  readonly endsAt: InputSignal<string | null> = input<string | null>(null);

  /** Whether the editor shows the window without editing it, as F2 on a cell the user cannot edit opens it. */
  readonly readonly: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** Writes the window's two bounds at a commit. */
  readonly write: InputSignal<(window: TmMembershipWindowValue) => void> = input.required<(window: TmMembershipWindowValue) => void>();

  /** The cell's value channel: the end, which a commit sets to the end it wrote. */
  readonly value = signal<string | null>(null);

  /** The editor commits values, never text. */
  readonly text = signal<string | null>(null).asReadonly();

  /** The durations' segments. */
  protected readonly ends = ENDS;

  /** The editor's choices, from the stored window until the user changes them. */
  protected readonly draft = linkedSignal<TmWindowDraft>(() => tmWindowDraft({ startsAt: this.startsAt(), endsAt: this.endsAt() }));

  /** Registers the strings, then the editor with the grid's cell, past its own controls' host. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    inject(TM_CELL_EDITOR_HOST, { skipSelf: true, optional: true })?.register(this);
  }

  /**
   * A string of the memberships' words.
   *
   * @param key - The key under `tm.admin.memberships`.
   * @returns The text.
   */
  protected word(key: string): string {
    return this.#l10n.ɵtext(`tm.admin.memberships.${key}`)();
  }

  /**
   * Turns the window Permanent or Time-limited.
   *
   * @param value - The checked segment.
   */
  protected limit(value: string | null): void {
    this.patch({ limited: value === 'limited' });
  }

  /**
   * Chooses how the start is set.
   *
   * @param value - The checked segment: `now` or `at`.
   */
  protected startBy(value: string | null): void {
    this.patch({ start: value === 'at' ? 'at' : 'now' });
  }

  /**
   * Chooses how the end is set.
   *
   * @param value - The checked segment: a duration or `custom`.
   */
  protected endBy(value: string | null): void {
    const end = ENDS.find((candidate) => candidate.value === value);
    if (end !== undefined) {
      this.patch({ end: end.value });
    }
  }

  /**
   * Changes some of the choices.
   *
   * @param change - The choices that change.
   */
  protected patch(change: Partial<{ limited: boolean; start: TmWindowStart; startsAt: string | null; end: TmWindowEnd; endsAt: string | null }>): void {
    this.draft.update((draft) => ({ ...draft, ...change }));
  }

  /** Writes both bounds from the choices at the commit instant; a read-only view writes nothing. */
  commit(): void {
    if (untracked(this.readonly)) {
      return;
    }
    const window = tmWindowWrites(untracked(this.draft), this.#now(), untracked(this.#format.timeZone));
    untracked(this.write)(window);
    this.value.set(window.endsAt);
  }

  /** Writes nothing: the choices are dropped with the pane. */
  cancel(): void {
    this.draft.set(tmWindowDraft({ startsAt: untracked(this.startsAt), endsAt: untracked(this.endsAt) }));
  }

  /** Focuses Permanent or Time-limited, whichever is checked. */
  focus(): void {
    this.#host.querySelector<HTMLInputElement>('input[type="radio"]:checked, input[type="radio"]')?.focus();
  }
}
