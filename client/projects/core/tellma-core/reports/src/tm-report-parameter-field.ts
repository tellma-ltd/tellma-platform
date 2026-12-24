// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  ViewEncapsulation,
  type InputSignal,
  type InputSignalWithTransform,
  type OutputEmitterRef,
  type Signal,
} from '@angular/core';
import type { TmJson, TmReportColumn, TmReportParameter } from '@tellma/core';
import { TM_FORM_FIELD_DEFAULTS, ɵtmControlSize, type TmControlSize } from '@tellma/core-ui';

import { ɵtmReportArgText } from './tm-report-args-url';
import { ɵTmReportFormat } from './tm-report-format';
import { ɵTmReportParameterControl } from './tm-report-parameter-control';
import { tmPrepareReports } from './tm-report-setup';

// One typed field of the parameter bar (spec 0034 §4.1): the control its
// parameter's type and display choose, in a 168 px form field. The control
// is a lazy chunk the field renders in a deferred block, so a page that
// shows a report without its bar, such as a details card, never downloads it
// or the component library's editors. A field shows the value supplied,
// else the run's effective value hinted "Default", and emits a commit on a
// pick, Enter or blur.

/**
 * Whether a value is absent: `undefined`, `null` or empty text.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export function ɵtmReportAbsent(value: TmJson | undefined): value is null | undefined | '' {
  return value === undefined || value === null || value === '';
}

/**
 * The column a parameter's value formats as: its type, display and format.
 *
 * @param parameter - The parameter.
 * @returns The column.
 */
export function ɵtmReportParameterColumn(parameter: TmReportParameter): TmReportColumn {
  const { type, display, format, entity } = parameter;
  return { role: 'Attribute', kind: 'Value', type: type ?? 'String', display, format, entity } as unknown as TmReportColumn;
}

/**
 * One parameter's field: the control its type and display choose, its
 * label, its required marker, and the run's effective value hinted
 * "Default" while nothing is supplied. The parameter bar and a dashboard's
 * bar compose it.
 *
 * @example
 * ```html
 * <tm-report-parameter-field [parameter]="asOf" [value]="args().AsOf" (committed)="host.setArgs({ AsOf: $event })" />
 * ```
 */
@Component({
  selector: 'tm-report-parameter-field',
  imports: [ɵTmReportParameterControl],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-parameter-field', '[attr.data-key]': 'parameter().key' },
  template: `
    <!-- The control loads with its chunk and the editors' code -->
    @defer (on immediate) {
      <tm-report-parameter-control />
    }
    <!-- Until it shows, its stand-in: the label's line and the control's box, at the size the form field will take,
         so the bar keeps its height as the control lands. The stand-in sits beside the block rather than in its
         placeholder, which the block removes as it inserts the control, before the control's first update pass. -->
    <div class="tm-report-parameter-field__placeholder" [attr.data-size]="placeholderSize()" aria-hidden="true">
      @if (!labelInside()) {
        <span class="tm-report-parameter-field__label">
          <span>{{ label() }}</span>
          @if (parameter().required) {
            <span>{{ requiredMarker }}</span>
          }
        </span>
      }
      <span class="tm-report-parameter-field__box"></span>
    </div>
  `,
  styles: `
    .tm-report-parameter-field {
      display: block;
      inline-size: 168px;
    }

    .tm-report-parameter-field__placeholder {
      display: flex;
      flex-direction: column;
      gap: var(--field-label-gap);
    }

    /* A frame may paint between the block inserting the control and the control's first update pass, which
       binds its form field's label and size: the control takes no room until that pass marks it ready, and its
       stand-in gives way only then, so the control replaces it whole, in one frame. */
    tm-report-parameter-control:not(.tm-report-parameter-control--ready) {
      display: none;
    }

    .tm-report-parameter-control--ready ~ .tm-report-parameter-field__placeholder {
      display: none;
    }

    /* The form field's label row, so a long label wraps where the field's own will. */
    .tm-report-parameter-field__label {
      display: flex;
      gap: var(--space-1);
      font-size: var(--field-label-font-size);
      font-weight: var(--weight-medium);
      /* The form field's label line, so the stand-in is as tall as the field in every language. */
      line-height: var(--field-label-line-height);
    }

    .tm-report-parameter-field__box {
      block-size: var(--field-height);
    }

    /* The form field's other steps: its label's gap and its box's height. */
    .tm-report-parameter-field__placeholder[data-size='sm'] {
      --field-label-gap: var(--field-label-gap-sm);
      --field-height: var(--field-height-sm);
    }

    .tm-report-parameter-field__placeholder[data-size='lg'] {
      --field-label-gap: var(--field-label-gap-lg);
      --field-height: var(--field-height-lg);
    }
  `,
})
export class TmReportParameterField {
  // ---------------------------------------------------------------------------
  // Inputs and outputs
  // ---------------------------------------------------------------------------

  /** The parameter. */
  readonly parameter: InputSignal<TmReportParameter> = input.required<TmReportParameter>();

  /** The value supplied; `undefined` while none is, `null` for an omission. */
  readonly value: InputSignal<TmJson | undefined> = input<TmJson | undefined>(undefined);

  /** The run's effective value, shown hinted "Default" while nothing is supplied. */
  readonly effective: InputSignal<TmJson | undefined> = input<TmJson | undefined>(undefined);

  /** The control's size; by default the form field's own. */
  readonly size: InputSignal<TmControlSize | undefined> = input<TmControlSize | undefined>(undefined);

  /** The text the control shows while it is empty; by default, the label when it sits inside, else none. */
  readonly placeholder: InputSignal<string> = input('');

  /** Whether the label sits inside the control, as its placeholder, as an assistant's answer shows it. */
  readonly labelInside: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** An error the run reported for the value, shown in the field's popover. */
  readonly error: InputSignal<string> = input('');

  /** Emits a commit: a pick, Enter or blur; `null` for a cleared field, which omits the parameter. */
  readonly committed: OutputEmitterRef<TmJson | null> = output<TmJson | null>();

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  readonly #format = inject(ɵTmReportFormat);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;

  /** Whether "Fill in" asked for the focus before the control landed. */
  #focusWanted = false;

  /** A typed value not yet committed; `undefined` while nothing is typed. Internal: the control writes it. */
  ɵdraft: TmJson | undefined = undefined;

  /** The value shown: the one supplied, else the effective one. Internal: the control shows it. */
  readonly ɵshown: Signal<TmJson | undefined> = computed(() => (this.value() === undefined ? this.effective() : this.value()));

  /** The label: the active slot's, else the label key's text, else the key. Internal: the control shows it. */
  readonly ɵlabel: Signal<string> = computed(() => this.#format.parameterLabel(this.parameter()));

  /** The label, as the stand-in shows it. */
  protected readonly label: Signal<string> = this.ɵlabel;

  /** The mark after a required parameter's label, whose width may be what wraps it. */
  protected readonly requiredMarker: string = inject(TM_FORM_FIELD_DEFAULTS).requiredMarker;

  /** The size step the control's form field takes: `size`, else the workspace's default at this width. */
  protected readonly placeholderSize: Signal<TmControlSize> = ɵtmControlSize(this.size);

  /** Registers the strings. */
  constructor() {
    tmPrepareReports();
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /** Focuses the field's control, as "Fill in" does; once it lands, when it is still loading. */
  focus(): void {
    const target = this.#element.querySelector<HTMLElement>('input, button, [tabindex="0"]');
    this.#focusWanted = target === null;
    target?.focus();
  }

  /** Takes the focus asked for while the control was loading. Internal: the control calls it once rendered. */
  ɵlanded(): void {
    if (this.#focusWanted) {
      this.focus();
    }
  }

  /**
   * Commits what is typed, as Enter and blur do: once per change, never the
   * effective value shown.
   */
  flush(): void {
    const draft = this.ɵdraft;
    this.ɵdraft = undefined;
    if (draft === undefined) {
      return;
    }
    // Empty text clears the field; a Guid commits in lower case.
    const value = ɵtmReportAbsent(draft) ? null : this.parameter().type === 'Guid' ? String(draft).trim().toLowerCase() : draft;
    const shown = this.ɵshown();
    if (value === null ? this.value() === null : !ɵtmReportAbsent(shown) && ɵtmReportArgText(value) === ɵtmReportArgText(shown)) {
      return;
    }
    this.committed.emit(value);
  }
}
