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
import { TmDecimals, TmEntities, TmLocalization, type TmId, type TmJson, type TmReportColumn, type TmReportParameter } from '@tellma/core';
import { TmEntityField } from '@tellma/core/entity-editing';
import type { TmControlSize } from '@tellma/core-ui';
import { TmDatePicker } from '@tellma/core-ui/date-picker';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { ɵtmFormatOffsetInstant, ɵtmInstantOfWallTime, ɵtmReadInstant, ɵtmWallTimeOf } from '@tellma/core-ui/l10n-input';
import { TmNumber } from '@tellma/core-ui/number';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import { ɵtmReportArgText, ɵtmReportDefaulted } from './tm-report-args-url';
import { ɵTmReportFormat } from './tm-report-format';
import { tmPrepareReports } from './tm-report-setup';

// One typed field of the parameter bar (spec 0034 §4.1): the control its
// parameter's type and display choose, in a 168 px form field. The controls
// load in a deferred block, so a page that shows a report without its bar,
// such as a details card, never downloads the component library's editors.
// A field shows the value supplied, else the run's effective value hinted
// "Default", and emits a commit on a pick, Enter or blur.

/** The control a parameter takes. */
type TmParameterControl = 'entity' | 'number' | 'select' | 'text' | 'date' | 'datetime' | 'offset';

/** One option of a select: its key in the select, its value and its label. */
interface TmParameterOption {
  /** The option's key: the value's text in lower case; empty for "Any". */
  readonly key: string;
  /** The value it commits; `null` for "Any". */
  readonly value: TmJson;
  /** Its label. */
  readonly label: string;
}

/**
 * Whether a value is absent: `undefined`, `null` or empty text.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
function absent(value: TmJson | undefined): value is null | undefined | '' {
  return value === undefined || value === null || value === '';
}

/**
 * A value as a number, whatever its form: a number, or decimal text such as
 * an echo or a link's text.
 *
 * @param value - The value.
 * @returns The number; `null` when it is none.
 */
function numberOf(value: TmJson | undefined): number | null {
  if (typeof value === 'number') {
    return value;
  }
  const decimal = typeof value === 'string' ? TmDecimals.parse(value) : null;
  return decimal === null ? null : TmDecimals.toNumber(decimal);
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
  imports: [TmDatePicker, TmEntityField, TmFormField, TmInput, TmNumber, TmOption, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  host: { class: 'tm-report-parameter-field', '[attr.data-key]': 'parameter().key' },
  template: `
    <!-- The control loads with the editors' code; until then, a box of the field's size -->
    @defer (on immediate) {
      <tm-form-field [label]="labelInside() ? '' : label()" [size]="size()" [error]="message()">
        <!-- "Default": the value shown is the run's, not one supplied -->
        @if (defaulted()) {
          <span tmLabelExtra class="tm-report-parameter-field__default">{{ defaultText() }}</span>
        }
        @switch (control()) {
          <!-- An entity's id: the entity picker -->
          @case ('entity') {
            <tm-entity-field
              [entity]="parameter().entity!"
              [create]="false"
              [required]="required()"
              [invalid]="message() !== ''"
              [value]="idValue()"
              [placeholder]="placeholder()"
              [aria-label]="ariaLabel()"
              (valueChange)="commit($event)"
            />
          }
          <!-- A number: committed on Enter or blur -->
          @case ('number') {
            <input
              tmNumber
              [value]="numberValue()"
              [required]="required()"
              [invalid]="message() !== ''"
              [minDecimals]="decimals()"
              [maxDecimals]="decimals()"
              [percent]="parameter().display === 'percent'"
              [grouping]="parameter().format?.grouping ?? true"
              [placeholder]="placeholder()"
              [attr.aria-label]="ariaLabel()"
              (valueChange)="draft = $event"
              (keydown)="onKey($event)"
              (blur)="flush()"
            />
          }
          <!-- Choices, an enum, months, weekdays or Yes and No: committed on selection -->
          @case ('select') {
            <tm-select
              [value]="selected()"
              [required]="required()"
              [invalid]="message() !== ''"
              [placeholder]="placeholder()"
              [aria-label]="ariaLabel()"
              (selectionChange)="choose($event)"
            >
              @for (option of options(); track option.key) {
                <tm-option [value]="option.key" [label]="option.label">{{ option.label }}</tm-option>
              }
            </tm-select>
          }
          <!-- Text, a type the server infers, and a Guid in a monospace face, left to right: committed on Enter or blur -->
          @case ('text') {
            <input
              tmInput
              [attr.dir]="parameter().type === 'Guid' ? 'ltr' : 'auto'"
              [class.tm-report-parameter-field__guid]="parameter().type === 'Guid'"
              [value]="textValue()"
              [required]="required()"
              [invalid]="message() !== ''"
              [placeholder]="placeholder()"
              [attr.aria-label]="ariaLabel()"
              (valueChange)="draft = $event"
              (keydown)="onKey($event)"
              (blur)="flush()"
            />
          }
          <!-- A date, and a date-time or an instant picked by its day -->
          @default {
            <tm-date-picker
              [value]="dayValue()"
              [calendar]="calendar()"
              [required]="required()"
              [invalid]="message() !== ''"
              [placeholder]="placeholder()"
              [aria-label]="ariaLabel()"
              (valueChange)="commitDay($event)"
            />
          }
        }
      </tm-form-field>
    } @placeholder {
      <!-- The label's line and the control's box, so the bar keeps its height as the editors land -->
      <div class="tm-report-parameter-field__placeholder">
        @if (!labelInside()) {
          <span class="tm-report-parameter-field__label">{{ label() }}</span>
        }
        <span class="tm-report-parameter-field__box"></span>
      </div>
    }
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

    .tm-report-parameter-field__label {
      overflow: hidden;
      font-size: var(--field-label-font-size);
      font-weight: var(--weight-medium);
      white-space: nowrap;
    }

    .tm-report-parameter-field__box {
      block-size: var(--field-height);
    }

    .tm-report-parameter-field__default {
      margin-inline-start: var(--space-1);
      color: var(--text-muted);
      font-size: var(--text-xs);
      font-weight: normal;
    }

    .tm-report-parameter-field__guid {
      font-family: var(--font-mono);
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

  /** Whether the label sits inside the control, as its placeholder, as an assistant's answer shows it. */
  readonly labelInside: InputSignalWithTransform<boolean, unknown> = input(false, { transform: booleanAttribute });

  /** An error the run reported for the value, shown in the field's popover. */
  readonly error: InputSignal<string> = input('');

  /** Emits a commit: a pick, Enter or blur; `null` for a cleared field, which omits the parameter. */
  readonly committed: OutputEmitterRef<TmJson | null> = output<TmJson | null>();

  // ---------------------------------------------------------------------------
  // Services and state
  // ---------------------------------------------------------------------------

  readonly #format = inject(ɵTmReportFormat);
  readonly #localization = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;

  /** A typed value not yet committed; `undefined` while nothing is typed. */
  protected draft: TmJson | undefined = undefined;

  /** The value shown: the one supplied, else the effective one. */
  readonly #shown: Signal<TmJson | undefined> = computed(() => (this.value() === undefined ? this.effective() : this.value()));

  /** The column the value formats as: the parameter's type, display and format. */
  readonly #column: Signal<TmReportColumn> = computed(() => ɵtmReportParameterColumn(this.parameter()));

  /** The control the parameter's type and display choose. */
  protected readonly control: Signal<TmParameterControl> = computed(() => {
    const { type, display, entity } = this.parameter();
    switch (type) {
      case 'Numeric':
        return entity !== undefined ? 'entity' : display === 'monthName' || display === 'weekdayName' || display === 'enum' ? 'select' : 'number';
      case 'Bool':
        return 'select';
      case 'String':
        return display === 'enum' ? 'select' : 'text';
      case 'Date':
        return 'date';
      case 'DateTime':
        return 'datetime';
      case 'DateTimeOffset':
        return 'offset';
      default:
        // A Guid, and a type the server infers: the text, which the server converts.
        return 'text';
    }
  });

  /** The label: the active slot's, else the label key's text, else the key. */
  protected readonly label: Signal<string> = computed(() => this.#format.parameterLabel(this.parameter()));

  /** Whether a run needs a value. */
  protected readonly required: Signal<boolean> = computed(() => this.parameter().required === true);

  /** The placeholder: the label, when it sits inside. */
  protected readonly placeholder: Signal<string> = computed(() => (this.labelInside() ? this.label() : ''));

  /** The control's accessible name, when no label names it. */
  protected readonly ariaLabel: Signal<string | null> = computed(() => (this.labelInside() ? this.label() : null));

  /** Whether the value shown is the run's effective one, hinted "Default". */
  protected readonly defaulted: Signal<boolean> = computed(() => this.value() === undefined && !absent(this.effective()));

  /** "Default". */
  protected readonly defaultText = this.#localization.ɵtext('tm.report.parameters.default');

  /** The popover's message: the run's error, else "Required" for a required field with no value. */
  protected readonly message: Signal<string> = computed(() => {
    if (this.error() !== '') {
      return this.error();
    }
    const parameter = this.parameter();
    const empty = absent(this.#shown()) && (this.value() !== undefined || !ɵtmReportDefaulted(parameter));
    return parameter.required === true && empty ? this.#localization.ɵtext('tm.report.parameters.required')() : '';
  });

  /** An entity field's id. */
  protected readonly idValue: Signal<TmId | null> = computed(() => {
    const value = this.#shown();
    if (typeof value === 'number') {
      return value;
    }
    const decimal = typeof value === 'string' ? TmDecimals.parse(value) : null;
    return decimal === null ? null : Number.isSafeInteger(TmDecimals.toNumber(decimal)) ? TmDecimals.toNumber(decimal) : decimal;
  });

  /** A number field's number. */
  protected readonly numberValue: Signal<number | null> = computed(() => numberOf(this.#shown()));

  /** A number's digits after the point: none for an integer, else the format's. */
  protected readonly decimals: Signal<number | undefined> = computed(() => {
    const parameter = this.parameter();
    return parameter.integer === true || parameter.display === 'integer' ? 0 : parameter.format?.decimals;
  });

  /** A text field's text. */
  protected readonly textValue: Signal<string> = computed(() => {
    const value = this.#shown();
    return absent(value) ? '' : String(value);
  });

  /** A date picker's day: a date's, a date-time's, or an instant's in the display zone. */
  protected readonly dayValue: Signal<string | null> = computed(() => {
    const value = this.#shown();
    if (typeof value !== 'string' || value === '') {
      return null;
    }
    if (this.control() === 'offset') {
      const at = ɵtmReadInstant(value);
      return at === null ? null : ɵtmWallTimeOf(at, this.#localization.timeZone()).date;
    }
    return value.slice(0, 10);
  });

  /** A date picker's calendar: the format's, else the viewer's. */
  protected readonly calendar = computed(() => this.#format.calendar(this.parameter().format?.calendar, true));

  /** A select's options: "Any" first when optional, and the value shown when no option has it. */
  protected readonly options: Signal<readonly TmParameterOption[]> = computed(() => {
    const parameter = this.parameter();
    const column = this.#column();
    const option = (value: TmJson, label?: string): TmParameterOption => ({
      key: this.#keyOf(value),
      value,
      label: label ?? this.#format.value(column, value),
    });
    const options: TmParameterOption[] = [];
    if (parameter.required !== true) {
      options.push({ key: '', value: null, label: this.#localization.ɵtext('tm.report.parameters.any')() });
    }

    // --- The values the display offers, in declaration order ---
    const format = parameter.format ?? {};
    if (parameter.type === 'Bool' && parameter.display !== 'enum') {
      options.push(option(true, this.#localization.ɵtext('tm.report.parameters.yes')()), option(false, this.#localization.ɵtext('tm.report.parameters.no')()));
    } else if (parameter.display === 'monthName') {
      // The twelve or thirteen months of the format's calendar, Gregorian when it names none.
      const calendar = this.#format.calendar(format.calendar, false)!;
      const months = calendar.monthsInYear(calendar.toParts(calendar.today()).year);
      for (let month = 1; month <= months; month++) {
        options.push(option(month));
      }
    } else if (parameter.display === 'weekdayName') {
      for (let day = 1; day <= 7; day++) {
        options.push(option(day));
      }
    } else {
      // A named enum's values once the metadata has loaded, else the inline choices.
      const named = format.enum !== undefined && this.#entities.loaded() ? this.#entities.enum(format.enum)?.values.map((entry) => entry.value) : undefined;
      for (const value of named ?? (format.choices ?? []).map((choice) => choice.value)) {
        options.push(option(value));
      }
    }

    // --- A value outside the choices, from a link, shows as its text ---
    const shown = this.#shown();
    if (!absent(shown) && !options.some((candidate) => candidate.key === this.#keyOf(shown))) {
      options.push(option(shown, String(shown)));
    }
    return options;
  });

  /** A select's selected key: the value shown's, "Any" for an omission, none while a required field is empty. */
  protected readonly selected: Signal<string | undefined> = computed(() => {
    const shown = this.#shown();
    return absent(shown) ? (this.required() ? undefined : '') : this.#keyOf(shown);
  });

  /** Registers the strings. */
  constructor() {
    tmPrepareReports();
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /** Focuses the field's control, as "Fill in" does. */
  focus(): void {
    this.#element.querySelector<HTMLElement>('input, button, [tabindex="0"]')?.focus();
  }

  /**
   * Commits what is typed, as Enter and blur do: once per change, never the
   * effective value shown.
   */
  flush(): void {
    const draft = this.draft;
    this.draft = undefined;
    if (draft === undefined) {
      return;
    }
    // Empty text clears the field; a Guid commits in lower case.
    const value = absent(draft) ? null : this.parameter().type === 'Guid' ? String(draft).trim().toLowerCase() : draft;
    const shown = this.#shown();
    if (value === null ? this.value() === null : !absent(shown) && ɵtmReportArgText(value) === ɵtmReportArgText(shown)) {
      return;
    }
    this.commit(value);
  }

  /**
   * Emits a commit.
   *
   * @param value - The value; `null` clears the field.
   */
  protected commit(value: TmJson | null): void {
    this.committed.emit(value);
  }

  /**
   * Commits on Enter, with or without a modifier.
   *
   * @param event - The key.
   */
  protected onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      this.flush();
    }
  }

  /**
   * Commits a select's option.
   *
   * @param key - The option's key.
   */
  protected choose(key: string): void {
    const option = this.options().find((candidate) => candidate.key === key);
    if (option !== undefined) {
      this.commit(option.value);
    }
  }

  /**
   * Commits a picked day: a date as it is, a date-time at the day's start,
   * an instant as the day's first instant in the display zone.
   *
   * @param day - The day, `yyyy-MM-dd`; `null` for a cleared field.
   */
  protected commitDay(day: string | null): void {
    if (day === null || day === '') {
      this.commit(null);
      return;
    }
    switch (this.control()) {
      case 'datetime':
        this.commit(`${day}T00:00:00`);
        return;
      case 'offset':
        this.commit(ɵtmFormatOffsetInstant(ɵtmInstantOfWallTime({ date: day, time: '00:00' }, this.#localization.timeZone()), 'UTC'));
        return;
      default:
        this.commit(day);
    }
  }

  /**
   * A value's key among a select's options: its text, numbers by value, text
   * ignoring case.
   *
   * @param value - The value.
   * @returns The key.
   */
  #keyOf(value: TmJson): string {
    return ɵtmReportArgText(value, this.parameter().type === 'Numeric' ? 'Numeric' : undefined).toLowerCase();
  }
}
