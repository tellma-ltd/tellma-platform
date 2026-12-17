// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, input, type InputSignal, model, type ModelSignal } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmOption, TmOptionGroup, TmSelect } from '@tellma/core-ui/select';

import type { TmLocaleRun } from './tm-locale-options';

// The control every locale field edits with (spec 0032 §4.2): a `tm-select`
// over the field's runs of options, the default option first when the
// field is nullable, and the stored value kept as an option when the runs
// lack it, so it is never lost. Bound to a details field's form node, it
// renders the select alone, named by the field's label, which the field's
// form field also gives the group around it; standalone, it renders the
// select in a form field of its own, bound through `value`.
// Each row is a plain string with `dir="auto"`.

/**
 * The select of a locale field. Internal: the locale fields render it.
 */
@Component({
  selector: 'tm-locale-select',
  imports: [FormField, TmFormField, TmOption, TmOptionGroup, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-locale-select' },
  styles: `
    :host {
      display: block;
    }

    /* A row: its text, then its muted detail at the inline end. */
    .tm-locale-select__row {
      display: flex;
      gap: var(--space-2);
      align-items: baseline;
      justify-content: space-between;
      min-inline-size: 0;
    }

    .tm-locale-select__detail {
      flex: none;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
  `,
  template: `
    @if (node(); as bound) {
      <!-- In a details field: the select alone, bound to the field's node. -->
      <tm-select [formField]="bound" [placeholder]="placeholder()" [displayWith]="displayWith" [aria-label]="name() || null">
        @if (nullLabel(); as text) {
          <tm-option [value]="null" [label]="text"><span dir="auto">{{ text }}</span></tm-option>
        }
        @for (run of runs(); track run.key) {
          @if (run.label; as heading) {
            <tm-option-group [label]="heading">
              @for (option of run.options; track option.value) {
                <tm-option [value]="option.value" [label]="option.label">
                  <span class="tm-locale-select__row"><span dir="auto">{{ option.text }}</span>
                    @if (option.detail) {
                      <span class="tm-locale-select__detail" dir="auto">{{ option.detail }}</span>
                    }
                  </span>
                </tm-option>
              }
            </tm-option-group>
          } @else {
            @for (option of run.options; track option.value) {
              <tm-option [value]="option.value" [label]="option.label">
                <span class="tm-locale-select__row"><span dir="auto">{{ option.text }}</span>
                  @if (option.detail) {
                    <span class="tm-locale-select__detail" dir="auto">{{ option.detail }}</span>
                  }
                </span>
              </tm-option>
            }
          }
        }
      </tm-select>
    } @else {
      <!-- Standalone: the select in a form field of its own, bound through value. -->
      <tm-form-field [label]="label()" [error]="error()">
        <tm-select [(value)]="value" [placeholder]="placeholder()" [displayWith]="displayWith" [disabled]="disabled()" [invalid]="error() !== ''">
          @if (nullLabel(); as text) {
            <tm-option [value]="null" [label]="text"><span dir="auto">{{ text }}</span></tm-option>
          }
          @for (run of runs(); track run.key) {
            @if (run.label; as heading) {
              <tm-option-group [label]="heading">
                @for (option of run.options; track option.value) {
                  <tm-option [value]="option.value" [label]="option.label">
                    <span class="tm-locale-select__row"><span dir="auto">{{ option.text }}</span>
                      @if (option.detail) {
                        <span class="tm-locale-select__detail" dir="auto">{{ option.detail }}</span>
                      }
                    </span>
                  </tm-option>
                }
              </tm-option-group>
            } @else {
              @for (option of run.options; track option.value) {
                <tm-option [value]="option.value" [label]="option.label">
                  <span class="tm-locale-select__row"><span dir="auto">{{ option.text }}</span>
                    @if (option.detail) {
                      <span class="tm-locale-select__detail" dir="auto">{{ option.detail }}</span>
                    }
                  </span>
                </tm-option>
              }
            }
          }
        </tm-select>
      </tm-form-field>
    }
  `,
})
export class ɵTmLocaleSelect {
  /** The details field's form node, or `undefined` when the select stands alone. */
  readonly field: InputSignal<FieldTree<unknown> | undefined> = input<FieldTree<unknown> | undefined>(undefined);

  /** The value, when the select stands alone. */
  readonly value: ModelSignal<string | null> = model<string | null>(null);

  /** The standalone form field's label. */
  readonly label: InputSignal<string> = input('');

  /**
   * The bound select's own name: the details field's label, which the group
   * around the select carries but the combobox inside must carry too; empty
   * for none.
   */
  readonly name: InputSignal<string> = input('');

  /** Whether the standalone select takes no input. */
  readonly disabled: InputSignal<boolean> = input(false);

  /** The standalone select's error, which marks it invalid; empty for none. */
  readonly error: InputSignal<string> = input('');

  /** The options, in runs. */
  readonly options: InputSignal<readonly TmLocaleRun[]> = input.required<readonly TmLocaleRun[]>();

  /** A stored value's text when the options lack it, as the field's view names it; the value itself when omitted. */
  readonly storedText: InputSignal<(value: string) => string> = input<(value: string) => string>((value) => value);

  /** The default option's text, or `null` when the field is not nullable. */
  readonly nullLabel: InputSignal<string | null> = input<string | null>(null);

  /** The bound node, typed as the select edits it. */
  protected readonly node = computed(() => this.field() as FieldTree<string | null> | undefined);

  /** The value shown: the node's when bound, else the model's. */
  readonly #current = computed<string | null>(() => {
    const node = this.node();
    const value = node === undefined ? this.value() : node().value();
    return typeof value === 'string' && value !== '' ? value : null;
  });

  /** The runs, with a stored value the options lack kept as an option of its own, first. */
  protected readonly runs = computed<readonly TmLocaleRun[]>(() => {
    const runs = this.options();
    const current = this.#current();
    if (current === null || runs.some((run) => run.options.some((option) => option.value === current))) {
      return runs;
    }
    // A run key no group's segment can take, since a zone id's segment holds no '#'.
    const text = this.storedText()(current);
    return [{ key: '#stored', label: null, options: [{ value: current, label: text, text, detail: null }] }, ...runs];
  });

  /** Each value's text, for the trigger. */
  readonly #texts = computed(() => new Map<string, string>(this.runs().flatMap((run) => run.options.map((option): [string, string] => [option.value, option.text]))));

  /** The trigger's text when the value is the default, or an empty field's when not nullable. */
  protected readonly placeholder = computed(() => this.nullLabel() ?? undefined);

  /**
   * A value's text on the trigger: the option's whole text rather than the
   * label its typeahead matches.
   *
   * @param value - The value.
   * @returns The text.
   */
  protected readonly displayWith = (value: string | null): string => (value === null ? (this.nullLabel() ?? '') : (this.#texts().get(value) ?? value));
}
