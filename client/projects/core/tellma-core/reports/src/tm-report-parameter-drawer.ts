// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, signal, viewChildren, ViewEncapsulation, type Signal } from '@angular/core';
import { TmLocalization, type TmJson, type TmReportArgs, type TmReportParameter } from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TM_MODAL_DATA, TmModalFooter, TmModalRef } from '@tellma/core-ui/modal';

import { ɵtmReportValueOf } from './tm-report-args-url';
import type { ɵTmReportBarSource } from './tm-report-parameter-bar';
import { TmReportParameterField } from './tm-report-parameter-field';

// The parameter bar's end drawer below `sm` (spec 0034 §4.2): the same
// fields at 46 px (`lg`), which hold their commits until Apply sends them
// all at once. The parameter bar loads it with import() on first use.

/** What the drawer opens over. */
export interface ɵTmReportParameterDrawerData {
  /** The host whose parameters it edits, or another source of its shape. */
  readonly host: ɵTmReportBarSource;
  /** The keys a run waits for, whose first field takes the focus, as "Fill in" opens it; none otherwise. */
  readonly focus?: readonly string[];
}

/**
 * The parameters' end drawer: each field, and Apply, which commits every
 * field's change at once. Internal: the parameter bar opens it.
 */
@Component({
  selector: 'tm-report-parameter-drawer',
  imports: [TmButton, TmModalFooter, TmReportParameterField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-parameter-drawer' },
  template: `
    <!-- The fields, one per line, at the touch height -->
    @for (parameter of fields(); track parameter.key) {
      <tm-report-parameter-field
        size="lg"
        [parameter]="parameter"
        [value]="valueOf(parameter)"
        [effective]="effectiveOf(parameter)"
        [error]="errorOf(parameter)"
        [placeholder]="placeholder()"
        (committed)="hold(parameter, $event)"
      />
    }
    <!-- Apply commits every change at once -->
    <div tmModalFooter>
      <button tmButton type="button" variant="secondary" (click)="close()">{{ cancelText() }}</button>
      <button tmButton type="button" variant="primary" (click)="apply()">{{ applyText() }}</button>
    </div>
  `,
  styles: `
    .tm-report-parameter-drawer {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .tm-report-parameter-drawer .tm-report-parameter-field {
      inline-size: auto;
    }
  `,
})
export class ɵTmReportParameterDrawer {
  readonly #data = inject<ɵTmReportParameterDrawerData>(TM_MODAL_DATA);
  readonly #host = this.#data.host;
  readonly #ref = inject(TmModalRef);
  readonly #localization = inject(TmLocalization);

  /** The fields on screen. */
  private readonly shownFields = viewChildren(TmReportParameterField);

  /** The changes held until Apply, by the parameters' keys. */
  readonly #held = signal<TmReportArgs>({});

  /** The parameters the bar shows. */
  protected readonly fields: Signal<readonly TmReportParameter[]> = computed(() => this.#host.ɵfields());

  /** The text an unset field shows. */
  protected readonly placeholder: Signal<string> = computed(() => this.#host.ɵplaceholder?.() ?? '');

  /** "Cancel". */
  protected readonly cancelText = this.#localization.ɵtext('tm.report.cancel');
  /** "Apply". */
  protected readonly applyText = this.#localization.ɵtext('tm.report.parameters.apply');
  /** The invalid-value message. */
  readonly #invalidText = this.#localization.ɵtext('tm.report.parameters.invalid');

  /** Says what a reload would lose, and focuses the first field a run waits for, when "Fill in" opened the drawer. */
  constructor() {
    // The changes held until Apply are input that a reload would lose, and so is text a field has yet to commit.
    this.#ref.unsaved = () => this.shownFields().some((field) => field.ɵdraft !== undefined) || Object.keys(this.#held()).length > 0;
    const keys = (this.#data.focus ?? []).map((key) => key.toLowerCase());
    if (keys.length > 0) {
      // The dialog takes its own first focus once rendered too; the field takes it after, in the next task.
      afterNextRender(() => setTimeout(() => this.shownFields().find((field) => keys.includes(field.parameter().key.toLowerCase()))?.focus()));
    }
  }

  /**
   * A field's value: its held change, else the one supplied.
   *
   * @param parameter - The parameter.
   * @returns The value; `undefined` while none is supplied.
   */
  protected valueOf(parameter: TmReportParameter): TmJson | undefined {
    const held = ɵtmReportValueOf(this.#held(), parameter.key);
    return held !== undefined ? held : ɵtmReportValueOf(this.#host.args(), parameter.key);
  }

  /**
   * The run's effective value of a parameter left to its default.
   *
   * @param parameter - The parameter.
   * @returns The value; `undefined` when the run applied none.
   */
  protected effectiveOf(parameter: TmReportParameter): TmJson | undefined {
    return ɵtmReportValueOf(this.#host.ɵeffective(), parameter.key);
  }

  /**
   * The error a run reported for a parameter's value.
   *
   * @param parameter - The parameter.
   * @returns The message; empty for none.
   */
  protected errorOf(parameter: TmReportParameter): string {
    return this.#host.ɵinvalid().includes(parameter.key.toLowerCase()) ? this.#invalidText() : '';
  }

  /**
   * Holds a field's commit until Apply.
   *
   * @param parameter - The parameter.
   * @param value - The value; `null` omits it.
   */
  protected hold(parameter: TmReportParameter, value: TmJson | null): void {
    this.#held.update((held) => ({ ...held, [parameter.key]: value }));
  }

  /** Commits every held change at once, and closes. */
  protected apply(): void {
    const held = this.#held();
    if (Object.keys(held).length > 0) {
      this.#host.setArgs(held);
    }
    this.#ref.close();
  }

  /** Closes without committing. */
  protected close(): void {
    this.#ref.close();
  }
}
