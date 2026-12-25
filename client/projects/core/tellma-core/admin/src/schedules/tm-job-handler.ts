// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal, type Signal } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { type TmColumnPlan, TmLocalization, type TmPlanRow, ɵTmClientMetadataStore } from '@tellma/core';
import { TmAttentionText } from '@tellma/core/attention-rows';
import { TmField, TmFieldEdit, TmFieldView } from '@tellma/core/details';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import { tmRegisterScheduleStrings } from './tm-schedule-strings';

// A schedule's job (spec 0032 §9): its handler key, labelled as the
// attention surfaces label a job (spec 0028 §11.2): the handler's label in
// the reader's language, else its English fallback, else the key. The
// field is write-once: a new schedule offers the handlers the metadata
// marks schedulable, and a stored one shows the label beside the key in
// mono, locked in edit mode. When the app offers no schedulable handler, as
// none of the platform's own is, a new schedule's field says so in place of
// the control. The search column's cell renders the same label.

/** A schedulable handler, as the select offers it. */
interface TmHandlerOption {
  /** The handler's key, such as `acme.statement-run`. */
  readonly key: string;
  /** Its label in the reader's language. */
  readonly label: string;
}

/**
 * A schedule's Job field: the handler's label and key, and in a new
 * schedule a select over the handlers that can be scheduled. Internal: the
 * schedule page's layout renders it.
 */
@Component({
  selector: 'tm-job-handler-field',
  imports: [FormField, TmField, TmFieldEdit, TmFieldView, TmOption, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    .tm-job-handler-field__view {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
      align-items: baseline;
      min-inline-size: 0;
    }

    .tm-job-handler-field__key {
      color: var(--text-secondary);
      font-family: var(--font-mono);
      font-size: var(--text-sm);
    }

    /* No handler to offer: the sentence in the control's place. */
    .tm-job-handler-field__none {
      margin: 0;
      color: var(--text-secondary);
    }
  `,
  template: `
    <tm-field [path]="path()" [readonly]="readonly()">
      <ng-template tmFieldView let-value>
        @if (keyOf(value); as key) {
          <!-- The label, then the key in mono, left to right. -->
          <span class="tm-job-handler-field__view">
            @if (labelOf(key); as label) {
              <span>{{ label }}</span>
            }
            <span class="tm-job-handler-field__key" dir="ltr">{{ key }}</span>
          </span>
        }
      </ng-template>
      <!-- A new schedule: the handlers that can be scheduled, or the sentence that none can. -->
      <ng-template tmFieldEdit let-field let-label="label">
        @if (options().length > 0) {
          <tm-select [formField]="keyField(field)" [aria-label]="label">
            @for (option of options(); track option.key) {
              <tm-option [value]="option.key" [label]="option.label">{{ option.label }}</tm-option>
            }
          </tm-select>
        } @else {
          <p class="tm-job-handler-field__none" data-tm-no-handlers>{{ none() }}</p>
        }
      </ng-template>
    </tm-field>
  `,
})
export class ɵTmJobHandlerField {
  readonly #l10n = inject(TmLocalization);
  readonly #text = inject(TmAttentionText);
  readonly #metadata = inject(ɵTmClientMetadataStore);

  /** The field's path, such as `HandlerKey`. */
  readonly path: InputSignal<string> = input.required<string>();

  /** Whether the field takes no input in create mode, beside the write-once lock that holds in edit mode. */
  readonly readonly: InputSignal<boolean> = input(false);

  /** Each handler's label, by its key, built once. */
  readonly #labels = new Map<string, Signal<string>>();

  /** "No job can be scheduled yet." */
  protected readonly none = this.#l10n.ɵtext('tm.admin.schedules.noHandlers');

  /** The handlers a new schedule may run, in the registry's order, each with its label. */
  protected readonly options: Signal<readonly TmHandlerOption[]> = computed(() =>
    (this.#metadata.current()?.jobHandlers ?? [])
      .filter((handler) => handler.schedulable)
      .map((handler) => ({ key: handler.key, label: this.#label(handler.key)() })),
  );

  /** Registers the strings. */
  constructor() {
    tmRegisterScheduleStrings(this.#l10n);
  }

  /**
   * The stored key.
   *
   * @param value - The value.
   * @returns The key, or `null` for none.
   */
  protected keyOf(value: unknown): string | null {
    return typeof value === 'string' && value !== '' ? value : null;
  }

  /**
   * A handler's label, when it says more than its key.
   *
   * @param key - The handler's key.
   * @returns The label, or `null` when the label is the key itself.
   */
  protected labelOf(key: string): string | null {
    const label = this.#label(key)();
    return label === key ? null : label;
  }

  /**
   * A handler's label, which follows the language: built once per key.
   *
   * @param key - The handler's key.
   * @returns The label.
   */
  #label(key: string): Signal<string> {
    let label = this.#labels.get(key);
    if (label === undefined) {
      label = this.#text.job({ handlerKey: key });
      this.#labels.set(key, label);
    }
    return label;
  }

  /**
   * The field as the select binds it: the handler's key.
   *
   * @param field - The field the edit template receives.
   * @returns The same field, typed as a key.
   */
  protected keyField(field: FieldTree<unknown>): FieldTree<string | undefined> {
    return field as FieldTree<string | undefined>;
  }
}

/**
 * The schedules' Job column: the handler's label in the reader's language.
 * Internal: the core feature's Schedules declaration loads it.
 */
@Component({
  selector: 'tm-job-handler-cell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ label() }}`,
  host: { class: 'tm-job-handler-cell' },
  styles: `
    /* One line at the row's height. */
    :host {
      display: block;
      min-inline-size: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  `,
})
export class ɵTmJobHandlerCell {
  readonly #text = inject(TmAttentionText);

  /** The cell's value: the handler's key, such as `core.blob-sweep`. */
  readonly value: InputSignal<unknown> = input.required<unknown>();

  /** The row. */
  readonly row: InputSignal<TmPlanRow> = input.required<TmPlanRow>();

  /** The column; `undefined` in a tile. */
  readonly column: InputSignal<TmColumnPlan | undefined> = input<TmColumnPlan | undefined>(undefined);

  /** The label, rebuilt when the value changes, which follows the language. */
  readonly #label = computed(() => {
    const key = this.value();
    return typeof key === 'string' && key !== '' ? this.#text.job({ handlerKey: key }) : null;
  });

  /** The label; empty for no key. */
  protected readonly label = computed(() => this.#label()?.() ?? '');
}
