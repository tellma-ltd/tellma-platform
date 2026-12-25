// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, Injectable, signal } from '@angular/core';
import {
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  type TmDisplayNameParts,
  type TmJson,
  type TmJsonObject,
  type TmReportChoice,
  type TmReportColumn,
  type TmReportDisplay,
  type TmReportFormat,
  type TmReportParameter,
  type TmValueDescriptor,
} from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import { TmL10n } from '@tellma/core-ui';
import { tmGregorianCalendar, tmStripBidiControls, type TmCalendar, type TmDateStyle } from '@tellma/core-ui/l10n';

// The value rules of a report's cells (spec 0034 §3.5): a column's label,
// and each value as its column's effective display and format write it. A
// cell receives only its own values, the row's cells at its column's
// ordinals (spec 0033 §9.2): one for a value or an expression, the slots of
// a text term, the id and the display-name columns of a navigation, the id
// and the variants of an image, the id and the name of a file. Every member
// reads signals, so a caller in a template or a computed() follows a switch
// of language, calendar, formats or zone with no run.

/** Something labelled the way a report labels its terms: three slots, then a string key. */
interface TmReportLabelled {
  /** The label in the first content language. */
  readonly label1?: string;
  /** The label in the second content language. */
  readonly label2?: string;
  /** The label in the third content language. */
  readonly label3?: string;
  /** A string key, in place of the labels. */
  readonly labelKey?: string;
}

// Spec 0033 §4.6: decimals and grouping suit only the number displays, and
// decimals run from 0 to 6. The report studio and the dashboard's settings
// read these, so the editors offer exactly the members the server takes.

/** The displays whose values take decimals. Internal: the editors of a display's format read it. */
export const ɵTM_REPORT_DECIMAL_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set<TmReportDisplay>(['number', 'percent']);

/** The displays whose values take digit grouping. Internal: the editors of a display's format read it. */
export const ɵTM_REPORT_GROUPED_DISPLAYS: ReadonlySet<TmReportDisplay> = new Set<TmReportDisplay>([...ɵTM_REPORT_DECIMAL_DISPLAYS, 'integer']);

/** The most digits after the point a format may ask for. Internal: the editors of a display's format read it. */
export const ɵTM_REPORT_MAX_DECIMALS = 6;

/** The exact formatters made so far, by locale and options. */
const FORMATTERS = new Map<string, Intl.NumberFormat>();

/**
 * An exact number formatter: `Intl.NumberFormat` formats decimal text at
 * full precision, where a double would round past 15 digits.
 *
 * @param locale - The locale.
 * @param decimals - The fraction digits, at least and at most.
 * @param grouping - Whether digits are grouped.
 * @param percent - Whether the value is a fraction shown as a percentage.
 * @returns The formatter.
 */
function exact(locale: string, decimals: number, grouping: boolean, percent: boolean): Intl.NumberFormat {
  const key = `${locale} ${decimals} ${grouping} ${percent}`;
  let format = FORMATTERS.get(key);
  if (format === undefined) {
    format = new Intl.NumberFormat(locale, {
      ...(percent && { style: 'percent' }),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      ...(!grouping && { useGrouping: false }),
    });
    FORMATTERS.set(key, format);
  }
  return format;
}

/**
 * The fraction digits a number shows when its format states none: none for
 * an integer; else the column's scale, or 6 for a floating result, less 2
 * for a percentage, kept within 0 to 6. The server sends the effective
 * digits, so this applies only where it does not, such as a coded table.
 * Internal: the cells and the chart's measure read it.
 *
 * @param display - The number's display.
 * @param scale - The column's scale; absent for a floating result.
 * @returns The digits.
 */
export function ɵtmReportDefaultDecimals(display: 'number' | 'integer' | 'percent', scale: number | undefined): number {
  if (display === 'integer') {
    return 0;
  }
  return Math.min(ɵTM_REPORT_MAX_DECIMALS, Math.max(0, (scale ?? 6) - (display === 'percent' ? 2 : 0)));
}

/**
 * Whether a cell holds nothing.
 *
 * @param value - The cell.
 * @returns Whether it is `null`, absent or empty text.
 */
function empty(value: TmJson | undefined): value is null | undefined | '' {
  return value === null || value === undefined || value === '';
}

/**
 * Whether two values are the same choice: numbers by value, whatever their
 * wire form (`3`, `"3.00"`), anything else by its text ignoring case, as SQL
 * groups it.
 *
 * @param choice - The choice's value.
 * @param value - The cell's value.
 * @returns Whether they match.
 */
function sameChoice(choice: string | number | boolean, value: TmJson): boolean {
  const numeric = (of: unknown): boolean => typeof of === 'number' || (typeof of === 'string' && /^-?\d+(?:\.\d+)?$/.test(of));
  if (numeric(choice) && numeric(value)) {
    return Number(choice) === Number(value);
  }
  // Case-insensitive but accent-sensitive, like the usual _CI_AS collation (spec 0033 §3.2).
  return String(choice).localeCompare(String(value), undefined, { sensitivity: 'accent' }) === 0;
}

/**
 * The display a column's values take: its effective display, else the one
 * its type implies.
 *
 * @param column - The column.
 * @returns The display.
 */
export function ɵtmReportDisplayOf(column: TmReportColumn): TmReportDisplay {
  if (column.display !== undefined) {
    return column.display;
  }
  switch (column.type) {
    case 'Numeric':
      return 'number';
    case 'Bool':
      return 'bool';
    case 'Date':
      return 'date';
    case 'DateTime':
      return 'datetime';
    case 'DateTimeOffset':
      return 'instant';
    default:
      return 'text';
  }
}

/**
 * Whether a column's values are numbers, which render in a left-to-right
 * isolate aligned to the physical right.
 *
 * @param column - The column.
 * @returns Whether its values are numbers.
 */
export function ɵtmReportNumeric(column: TmReportColumn): boolean {
  if (column.kind !== 'Value' && column.kind !== 'Expression') {
    return false;
  }
  const display = ɵtmReportDisplayOf(column);
  return display === 'number' || display === 'integer' || display === 'percent';
}

/**
 * Formats a report's values and labels its columns, under the viewer's
 * language, formats, calendar and zone. Internal to the entry point: the
 * report cell, the renderers and the host's messages read through it.
 */
@Injectable({ providedIn: 'root' })
export class ɵTmReportFormat {
  readonly #l10n = inject(TmL10n);
  readonly #localization = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #names = inject(TmDisplayNames);
  readonly #formats = inject(TmFormats);

  /** The format calendars that have loaded, by code; Gregorian is always there. */
  readonly #calendars = signal<ReadonlyMap<string, TmCalendar>>(new Map([['gc', tmGregorianCalendar()]]));

  /** The format calendars whose loads have started. */
  readonly #loading = new Set<string>();

  /** The display-name rows made so far, by a navigation cell's values, so each row's name is computed once. */
  readonly #rows = new WeakMap<readonly TmJson[], TmJsonObject>();

  // ---------------------------------------------------------------------------
  // Labels
  // ---------------------------------------------------------------------------

  /**
   * Something's label: the active slot's label, else slot 1's, else the
   * text of its string key; empty when it has none.
   *
   * @param of - The labelled thing: a term, a choice or a parameter.
   * @returns The label.
   */
  labelOf(of: TmReportLabelled): string {
    const slot = this.#localization.contentSlot();
    const slotted = [of.label1, of.label2, of.label3][slot - 1];
    const label = slotted !== undefined && slotted !== '' ? slotted : of.label1;
    if (label !== undefined && label !== '') {
      return label;
    }
    return of.labelKey !== undefined && of.labelKey !== '' ? this.#localization.ɵtext(of.labelKey)() : '';
  }

  /**
   * A column's header: its label, else the slash label of its path from the
   * report's root, else its expression.
   *
   * @param column - The column.
   * @param root - The report's root entity.
   * @returns The header.
   */
  label(column: TmReportColumn, root: string | undefined): string {
    const label = this.labelOf(column);
    if (label !== '') {
      return label;
    }
    if (column.path !== undefined && column.path !== '') {
      const resolved = root !== undefined && this.#entities.loaded() ? this.#entities.resolve(root, column.path) : null;
      return resolved?.label() ?? column.path.split('.').join(' / ');
    }
    return column.expression ?? '';
  }

  /**
   * Whether a column is headed by its expression's text, which shows as code.
   *
   * @param column - The column.
   * @returns Whether nothing but its expression names it.
   */
  headedByExpression(column: TmReportColumn): boolean {
    return this.labelOf(column) === '' && (column.path === undefined || column.path === '') && column.expression !== undefined;
  }

  /**
   * A parameter's label: its slots, its string key, else its key.
   *
   * @param parameter - The parameter.
   * @returns The label.
   */
  parameterLabel(parameter: TmReportParameter): string {
    return this.labelOf(parameter) || parameter.key;
  }

  // ---------------------------------------------------------------------------
  // Values
  // ---------------------------------------------------------------------------

  /**
   * A cell's text, as a copy, an accessible name or a non-grid surface
   * writes it: a navigation's display name, a text term's active slot, a
   * file's name, and any value through its column's display and format.
   * An image has no text.
   *
   * @param column - The column.
   * @param values - The row's cells at the column's ordinals.
   * @returns The text; empty for no value.
   */
  text(column: TmReportColumn, values: readonly TmJson[]): string {
    switch (column.kind) {
      case 'Navigation': {
        const parts = this.parts(column, values);
        return parts === null ? '' : parts.prefix === null ? parts.name : `${parts.prefix} - ${parts.name}`;
      }
      case 'Text': {
        const slot = this.#localization.contentSlot();
        const slotted = values[slot - 1];
        const text = empty(slotted) ? values[0] : slotted;
        return empty(text) ? '' : String(text);
      }
      case 'Image':
        return '';
      case 'File':
        return empty(values[1]) ? '' : String(values[1]);
      default:
        return this.value(column, values[0]);
    }
  }

  /**
   * A navigation cell's display name as its parts, for `tm-display-name`.
   *
   * @param column - The navigation column.
   * @param values - Its id, then its display-name columns.
   * @returns The parts; `null` when the cell names no row.
   */
  parts(column: TmReportColumn, values: readonly TmJson[]): TmDisplayNameParts | null {
    if (empty(values[0]) || column.entity === undefined) {
      return null;
    }
    return this.#names.parts(column.entity, this.#row(column.entity, values))();
  }

  /**
   * One value as its column's display and format write it.
   *
   * @param column - The column, whose display, format, type and scale apply.
   * @param value - The value, as the wire sends it.
   * @returns The text; empty for no value.
   */
  value(column: TmReportColumn, value: TmJson | undefined): string {
    if (empty(value)) {
      return '';
    }
    const format = column.format ?? {};
    const display = ɵtmReportDisplayOf(column);

    // --- An enum display: the named enum's labels, else the choices; else as without it ---
    // The named enum is read only once the metadata has loaded; reading `loaded()` makes a
    // reactive caller run again once it does.
    if (display === 'enum') {
      const named = format.enum !== undefined && this.#entities.loaded() ? this.#entities.enum(format.enum)?.label(String(value))() : undefined;
      if (named !== undefined && named !== String(value)) {
        return named;
      }
      const choice = (format.choices ?? []).find((candidate: TmReportChoice) => sameChoice(candidate.value, value));
      const label = choice === undefined ? '' : this.labelOf(choice);
      return label !== '' ? label : this.value({ ...column, display: undefined }, value);
    }

    const locale = this.#l10n.locale();
    switch (display) {
      case 'number':
      case 'integer':
      case 'percent':
        return this.#number(value, display, format.decimals ?? ɵtmReportDefaultDecimals(display, column.scale), format.grouping ?? true, locale);
      case 'monthName':
        return this.#l10n.formatMonthName(Number(value), { calendar: this.calendar(format.calendar, false) });
      case 'weekdayName':
        return this.#l10n.formatWeekdayName(Number(value));
      case 'date':
      case 'month':
      case 'quarter':
      case 'year':
        return this.#l10n.formatDate(String(value), {
          calendar: this.calendar(format.calendar, true),
          dateStyle: display === 'date' ? ((format.dateStyle ?? 'numeric') as TmDateStyle) : display,
        });
      case 'instant':
        return this.#formats.ɵgridText(value, this.#descriptor('instant'));
      case 'datetime':
        return this.#formats.text(value, this.#descriptor('datetime'), 'grid');
      case 'bool':
        return this.#formats.text(value === true || value === 'true', this.#descriptor('bool'), 'grid');
      default:
        return String(value);
    }
  }

  /**
   * The zone label a column of instants appends to its header while the
   * display zone's offset differs from the device's, such as " (GMT+3)".
   *
   * @param column - The column.
   * @returns The suffix; empty for any other column.
   */
  zoneSuffix(column: TmReportColumn): string {
    return (column.kind === 'Value' || column.kind === 'Expression') && ɵtmReportDisplayOf(column) === 'instant'
      ? this.#formats.zoneSuffix(this.#descriptor('instant'))()
      : '';
  }

  /**
   * A number from its exact wire form: decimal text formats digit for digit,
   * never through a double.
   *
   * @param value - The value: a number or decimal text.
   * @param display - The number's display.
   * @param decimals - The fraction digits, at least and at most.
   * @param grouping - Whether digits are grouped.
   * @param locale - The locale.
   * @returns The text, in the locale's digits and without bidi controls.
   */
  #number(value: TmJson, display: 'number' | 'integer' | 'percent', decimals: number, grouping: boolean, locale: string): string {
    const text = typeof value === 'number' ? (Number.isFinite(value) ? value : null) : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? value : null;
    if (text === null) {
      return String(value);
    }
    // The ES2023 signature takes decimal text as an exact decimal; the
    // project's library target predates it.
    const format = exact(locale, decimals, grouping, display === 'percent').format as (value: number | string) => string;
    return tmStripBidiControls(format(text));
  }

  /**
   * The calendar a date's text is written in: the format's, once it has
   * loaded, else the viewer's for a date or Gregorian for a month's name.
   * A parameter's date picker and month select read it too.
   *
   * @param code - The format's calendar code.
   * @param viewer - Whether the viewer's calendar applies when the format names none.
   * @returns The calendar; `undefined` lets the formatter take the viewer's.
   */
  calendar(code: TmReportFormat['calendar'], viewer: boolean): TmCalendar | undefined {
    if (code !== undefined) {
      return this.#calendarOf(code) ?? (viewer ? undefined : tmGregorianCalendar());
    }
    return viewer ? undefined : tmGregorianCalendar();
  }

  /**
   * A format's calendar by its code: the viewer's own when it is the active
   * one, else from its entry point, `undefined` until it lands. Read in a
   * reactive context, the text updates once it does.
   *
   * @param code - The calendar's code.
   * @returns The calendar, or `undefined` while it loads.
   */
  #calendarOf(code: NonNullable<TmReportFormat['calendar']>): TmCalendar | undefined {
    if (this.#localization.calendarCode() === code) {
      return this.#localization.calendar();
    }
    const calendar = this.#calendars().get(code);
    if (calendar === undefined && !this.#loading.has(code)) {
      this.#loading.add(code);
      // The calendar entry points the viewer's own switch loads, shared with it.
      const load = code === 'uq'
        ? import('@tellma/core-ui/calendar-umalqura').then((module) => module.tmUmalquraCalendar())
        : import('@tellma/core-ui/calendar-ethiopic').then((module) => module.tmEthiopicCalendar());
      void load.then(
        (loaded) => this.#calendars.update((calendars) => new Map(calendars).set(code, loaded)),
        // A failed load is tried again on the next read.
        () => this.#loading.delete(code),
      );
    }
    return calendar;
  }

  /**
   * The type facts of a value the entity entry point formats.
   *
   * @param type - The value's type.
   * @returns The descriptor.
   */
  #descriptor(type: 'instant' | 'datetime' | 'bool'): TmValueDescriptor {
    return DESCRIPTORS[type];
  }

  /**
   * A navigation cell's display-name row: its values under the wire names
   * the target entity's metadata gives the display-name columns, which
   * arrive in the order the display names read them. Made once per cell.
   *
   * @param entity - The target entity.
   * @param values - The id, then the display-name columns.
   * @returns The row.
   */
  #row(entity: string, values: readonly TmJson[]): TmJsonObject {
    // Until the metadata loads, the row is made each time and kept nowhere,
    // and reading `loaded()` makes a reactive caller run again once it does.
    if (!this.#entities.loaded()) {
      return {};
    }
    let row = this.#rows.get(values);
    if (row === undefined) {
      // The metadata's JSON names, never a casing rule of our own: the server
      // names an acronym-led property such as SKU `sku`, not `sKU`.
      const names = this.#names.select(entity);
      const descriptor = this.#entities.get(entity);
      row = Object.fromEntries(names.map((name, index) => [descriptor.property(name)?.json ?? name, values[index] ?? null]));
      this.#rows.set(values, row);
    }
    return row;
  }
}

/** The descriptors of the values the entity entry point formats, made once. */
const DESCRIPTORS: Readonly<Record<'instant' | 'datetime' | 'bool', TmValueDescriptor>> = {
  instant: { type: 'instant', nullable: true },
  datetime: { type: 'datetime', nullable: true },
  bool: { type: 'bool', nullable: true },
};

