// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, ViewEncapsulation, type Signal } from '@angular/core';
import { TmDecimals, TmEntities, TmLocalization, type TmId, type TmJson, type TmReportColumn } from '@tellma/core';
import { TmEntityField } from '@tellma/core/entity-editing';
import { TmDatePicker } from '@tellma/core-ui/date-picker';
import { TmFormField } from '@tellma/core-ui/form-field';
import { TmInput } from '@tellma/core-ui/input';
import { ɵtmFormatOffsetInstant, ɵtmInstantOfWallTime, ɵtmReadInstant, ɵtmWallTimeOf } from '@tellma/core-ui/l10n-input';
import { TmNumber } from '@tellma/core-ui/number';
import { TmOption, TmSelect } from '@tellma/core-ui/select';

import { ɵtmReportArgText, ɵtmReportDefaulted } from './tm-report-args-url';
import { ɵTmReportFormat } from './tm-report-format';
import { ɵtmReportAbsent, ɵtmReportParameterColumn, TmReportParameterField } from './tm-report-parameter-field';

// The control of one parameter field (spec 0034 §4.1), in a lazy chunk of its
// own: the field renders it in a deferred block, so a page that shows a
// report without its bar, such as a details card, never downloads it or the
// component library's editors it uses. It reads its field's inputs and
// commits through the field.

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
 * The control of the parameter field it renders in: the form field with its
 * label, its "Default" hint and its message, around the editor the
 * parameter's type and display choose. Internal: the parameter field
 * renders it.
 */
@Component({
  selector: 'tm-report-parameter-control',
  // Set by its first update pass, with its form field's: the field shows it, and hides its stand-in, only then.
  host: { '[class.tm-report-parameter-control--ready]': 'true' },
  imports: [TmDatePicker, TmEntityField, TmFormField, TmInput, TmNumber, TmOption, TmSelect],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the field's own block, so they apply to its children unscoped.
  encapsulation: ViewEncapsulation.None,
  template: `
    <tm-form-field [label]="field.labelInside() ? '' : label()" [size]="field.size()" [error]="message()">
      <!-- "Default": the value shown is the run's, not one supplied -->
      @if (defaulted()) {
        <span tmLabelExtra class="tm-report-parameter-field__default">{{ defaultText() }}</span>
      }
      @switch (control()) {
        <!-- An entity's id: the entity picker -->
        @case ('entity') {
          <tm-entity-field
            [entity]="field.parameter().entity!"
            [create]="false"
            [required]="required()"
            [invalid]="message() !== ''"
            [value]="idValue()"
            [placeholder]="placeholder()"
            [aria-label]="ariaLabel()"
            (valueChange)="field.committed.emit($event)"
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
            [percent]="field.parameter().display === 'percent'"
            [grouping]="field.parameter().format?.grouping ?? true"
            [placeholder]="placeholder()"
            [attr.aria-label]="ariaLabel()"
            (valueChange)="hold($event)"
            (keydown)="commitOnEnter($event)"
            (blur)="field.flush()"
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
            [attr.dir]="field.parameter().type === 'Guid' ? 'ltr' : 'auto'"
            [class.tm-report-parameter-field__guid]="field.parameter().type === 'Guid'"
            [value]="textValue()"
            [required]="required()"
            [invalid]="message() !== ''"
            [placeholder]="placeholder()"
            [attr.aria-label]="ariaLabel()"
            (valueChange)="hold($event)"
            (keydown)="commitOnEnter($event)"
            (blur)="field.flush()"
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
  `,
  styles: `
    /* A line height of its own text's size, so the hint, which shows once a run applies a default, fits the
       label's line in every script and never makes the field taller than its placeholder. */
    .tm-report-parameter-field__default {
      margin-inline-start: var(--space-1);
      color: var(--text-muted);
      font-size: var(--text-xs);
      font-weight: normal;
      line-height: 1;
    }

    .tm-report-parameter-field__guid {
      font-family: var(--font-mono);
    }
  `,
})
export class ɵTmReportParameterControl {
  // ---------------------------------------------------------------------------
  // Services and state
  // ---------------------------------------------------------------------------

  /** The field the control renders in, whose inputs it reads and whose output it emits. */
  protected readonly field = inject(TmReportParameterField);

  /** The report's value formats, for the select's labels and the active calendar. */
  readonly #format = inject(ɵTmReportFormat);
  /** The localization, for the strings, the language and the display zone. */
  readonly #localization = inject(TmLocalization);
  /** The entity model, for a select's enum values. */
  readonly #entities = inject(TmEntities);

  /** The value shown: the one supplied, else the effective one. */
  readonly #shown: Signal<TmJson | undefined> = computed(() => this.field.ɵshown());

  /** The column the value formats as: the parameter's type, display and format. */
  readonly #column: Signal<TmReportColumn> = computed(() => ɵtmReportParameterColumn(this.field.parameter()));

  /** The control the parameter's type and display choose. */
  protected readonly control: Signal<TmParameterControl> = computed(() => {
    const { type, display, entity } = this.field.parameter();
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

  /** The field's label. */
  protected readonly label: Signal<string> = computed(() => this.field.ɵlabel());

  /** Whether a run needs a value. */
  protected readonly required: Signal<boolean> = computed(() => this.field.parameter().required === true);

  /** The placeholder: the field's own, else the label when it sits inside; else empty. */
  protected readonly placeholder: Signal<string> = computed(() => this.field.placeholder() || (this.field.labelInside() ? this.label() : ''));

  /** The control's name when the label sits inside it, where no form field's label names it. */
  protected readonly ariaLabel: Signal<string | null> = computed(() => (this.field.labelInside() ? this.label() : null));

  /** Whether the value shown is the run's effective one, hinted "Default". */
  protected readonly defaulted: Signal<boolean> = computed(() => this.field.value() === undefined && !ɵtmReportAbsent(this.field.effective()));

  /** "Default". */
  protected readonly defaultText = this.#localization.ɵtext('tm.report.parameters.default');

  /** The popover's message: the run's error, else "Required" for a required field with no value. */
  protected readonly message: Signal<string> = computed(() => {
    if (this.field.error() !== '') {
      return this.field.error();
    }
    const parameter = this.field.parameter();
    const empty = ɵtmReportAbsent(this.#shown()) && (this.field.value() !== undefined || !ɵtmReportDefaulted(parameter));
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
    const parameter = this.field.parameter();
    return parameter.integer === true || parameter.display === 'integer' ? 0 : parameter.format?.decimals;
  });

  /** A text field's text. */
  protected readonly textValue: Signal<string> = computed(() => {
    const value = this.#shown();
    return ɵtmReportAbsent(value) ? '' : String(value);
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
  protected readonly calendar = computed(() => this.#format.calendar(this.field.parameter().format?.calendar, true));

  /** A select's options: "Any" first when optional, and the value shown when no option has it. */
  protected readonly options: Signal<readonly TmParameterOption[]> = computed(() => {
    const parameter = this.field.parameter();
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
    if (!ɵtmReportAbsent(shown) && !options.some((candidate) => candidate.key === this.#keyOf(shown))) {
      options.push(option(shown, String(shown)));
    }
    return options;
  });

  /** A select's selected key: the value shown's, "Any" for an omission, none while a required field is empty. */
  protected readonly selected: Signal<string | undefined> = computed(() => {
    const shown = this.#shown();
    return ɵtmReportAbsent(shown) ? (this.required() ? undefined : '') : this.#keyOf(shown);
  });

  /** Hands the field the focus "Fill in" asked for while the control was loading. */
  constructor() {
    afterNextRender(() => this.field.ɵlanded());
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /**
   * Holds what is typed until Enter or blur commits it.
   *
   * @param value - The typed value.
   */
  protected hold(value: TmJson | undefined): void {
    this.field.ɵdraft = value;
  }

  /**
   * Commits what is typed on Enter. Every other key, Tab included, is left
   * to the input: the handler returns nothing, since an Angular event
   * handler that returns `false` cancels the key's default action. Enter
   * that ends an IME composition commits nothing.
   *
   * @param event - The key.
   */
  protected commitOnEnter(event: KeyboardEvent): void {
    // keyCode 229 is the composition key some engines report instead of isComposing.
    if (event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
      this.field.flush();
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
      this.field.committed.emit(option.value);
    }
  }

  /**
   * Commits a picked day: a date as it is, a date-time at the day's start,
   * an instant as the day's first instant in the display zone.
   *
   * @param day - The day, `yyyy-MM-dd`; `null` for a cleared field.
   */
  protected commitDay(day: string | null): void {
    const control = this.control();
    this.field.committed.emit(
      day === null || day === ''
        ? null
        : control === 'datetime'
          ? `${day}T00:00:00`
          : control === 'offset'
            ? ɵtmFormatOffsetInstant(ɵtmInstantOfWallTime({ date: day, time: '00:00' }, this.#localization.timeZone()), 'UTC')
            : day,
    );
  }

  /**
   * A value's key among a select's options: its text, numbers by value, text
   * ignoring case.
   *
   * @param value - The value.
   * @returns The key.
   */
  #keyOf(value: TmJson): string {
    return ɵtmReportArgText(value, this.field.parameter().type === 'Numeric' ? 'Numeric' : undefined).toLowerCase();
  }
}
