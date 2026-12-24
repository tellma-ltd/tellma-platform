// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT } from '@angular/common';
import { DestroyRef, untracked, type Injector } from '@angular/core';
import { Router } from '@angular/router';
import {
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  TmPageContexts,
  TmTelemetry,
  TmUrls,
  type TmJson,
  type TmPathResolution,
  type TmReportColumn,
  type TmReportResult,
  type TmReportValueType,
} from '@tellma/core';
import { tmQx, tmQxPrint, type TmQx } from '@tellma/core/entity';
import { ɵtmSlotName } from '@tellma/core/private';
import { tmStripBidiControls } from '@tellma/core-ui/l10n';

import type { TmReportDrillEvent } from './tm-report-context';
import { ɵTmReportFormat } from './tm-report-format';
import type { TmReportHost } from './tm-report-host';
import { ɵtmReportOutputStrings } from './tm-report-output-strings';
import { ɵtmReportParameterColumn } from './tm-report-parameter-field';

// Drill-through (spec 0034 §8): a summary row, a pivot cell or a chart point
// opens the list of the rows behind its number. The renderers name the
// coordinate (each dimension's member and the measures whose conditions
// apply); this file turns it into one condition per member and measure,
// shaped as spec 0033 §9.4's table gives it and written through tmQx, joins
// them to the result's bound filter, and opens /{t}/list/{segment}#d=… with
// the source page in the navigation state. Nothing is concatenated: the
// server's bound texts enter as raw nodes, every literal through tmQx. It
// loads on the first drill, or as a summary with drill-through shows, so the
// entry point's first chunk carries none of it.

/** What a drill opens from, as `tm.report.drill` records it. Internal. */
export type ɵTmReportDrillSource = 'summary' | 'pivot' | 'chart';

/** One member of a drill's coordinate. Internal: the renderers name them. */
export interface ɵTmReportDrillMember {
  /** The result column of the member's dimension, by its position among the result's columns. */
  readonly column: number;
  /**
   * The member's values, as the column's row-set cells hold them: a
   * navigation's id first, a text term's slots in order, a value or an
   * expression's one value; a `null` id or value for "(None)".
   */
  readonly values: readonly TmJson[];
  /** Whether the member stands for its subtree: a tree member with children of its own dimension. */
  readonly subtree?: boolean;
  /** The member as the renderer shows it, which its chip reads. */
  readonly text: string;
}

/** A drill a renderer asks for. Internal. */
export interface ɵTmReportDrillTarget {
  /** What it opens from. */
  readonly from: ɵTmReportDrillSource;
  /** Each dimension's member; none for a total. */
  readonly members: readonly ɵTmReportDrillMember[];
  /** The measure columns whose conditions apply, joined by `or`; none, or one without a condition, adds nothing. */
  readonly measures: readonly number[];
  /** Whether it opens in a new tab. */
  readonly newTab: boolean;
}

/** A chip of the drill-through list: a member, the measure or an argument, as displayed. */
type TmDrillChip = TmReportDrillEvent['chips'][number];

// The literals bind as the server binds arguments (spec 0010 §F.10).
/**
 * A literal of a result column's type, as the server binds one: numbers as
 * decimal text, dates, date-times, instants and guids through `cast`, `null`
 * as `null`.
 *
 * @param type - The column's Queryex type.
 * @param value - The value, as the wire sends it.
 * @returns The literal.
 * @throws TypeError when the value is not one of the type.
 */
function literal(type: TmReportValueType, value: TmJson | undefined): TmQx {
  if (value === null || value === undefined) {
    return tmQx.null();
  }
  const cast = (text: TmQx, target: string): TmQx => tmQx.call('cast', text, tmQx.str(target));
  switch (type) {
    case 'Numeric':
      return tmQx.num(typeof value === 'number' ? value : String(value));
    case 'Bool':
      return tmQx.bool(value === true || value === 'true');
    case 'Date':
      // A date may arrive as the midnight of its day.
      return cast(tmQx.literal('date', String(value).slice(0, 10)), 'date');
    case 'DateTime':
      return cast(tmQx.literal('datetime', value), 'datetime');
    case 'DateTimeOffset':
      return cast(tmQx.literal('instant', value), 'datetimeoffset');
    case 'Guid':
      return cast(tmQx.str(String(value).toLowerCase()), 'guid');
    default:
      return tmQx.str(String(value));
  }
}

/**
 * An id literal: a key is an `int` or a `long`, the latter as decimal text.
 *
 * @param id - The id.
 * @returns The literal; `null` for no id.
 */
function idLiteral(id: TmJson | undefined): TmQx {
  return id === null || id === undefined || id === '' ? tmQx.null() : tmQx.num(typeof id === 'number' ? id : String(id));
}

// One row of spec 0033 §9.4's table per kind of dimension.
/**
 * The condition of one member: by its key, its subtree, its text slots or
 * its value, by the kind of its dimension.
 *
 * @param column - The member's dimension column.
 * @param term - The column's bound term: an expression dimension's text.
 * @param member - The member.
 * @param resolution - The column's path read against the root; `null` when it does not resolve.
 * @returns The condition; `null` for a column no row is grouped by (an image or a file).
 * @throws TypeError for an expression dimension without its bound text.
 */
function memberCondition(column: TmReportColumn, term: string | null, member: ɵTmReportDrillMember, resolution: TmPathResolution | null): TmQx | null {
  const path = column.path ?? '';
  switch (column.kind) {
    case 'Navigation': {
      // A tree member with children of its own: the member and its subtree.
      if (member.subtree === true) {
        return tmQx.call('descendantOf', tmQx.path(`${path}.Id`), idLiteral(member.values[0]));
      }
      // Anything else compares the foreign key: a flat or childless member, a phantom (its node), "(None)".
      return tmQx.eq(tmQx.path(resolution?.fkPath ?? `${path}Id`), idLiteral(member.values[0]));
    }
    case 'Text': {
      // Every slot the term grouped by, each one's value, an empty slot as null.
      const prefix = path.includes('.') ? `${path.slice(0, path.lastIndexOf('.'))}.` : '';
      const slots = resolution?.end.kind === 'text' ? resolution.end.slots.map((slot) => `${prefix}${slot.name}`) : ([1, 2, 3] as const).map((slot) => ɵtmSlotName(path, slot));
      return tmQx.and(...member.values.slice(0, slots.length).map((value, index) => tmQx.eq(tmQx.path(slots[index]!), literal('String', value === '' ? null : value))));
    }
    case 'Expression':
      if (term === null) {
        throw new TypeError(`The expression of column ${column.expression ?? ''} has no bound text.`);
      }
      return tmQx.eq(tmQx.raw(term), literal(column.type, member.values[0]));
    case 'Value':
      return tmQx.eq(tmQx.path(path), literal(column.type, member.values[0]));
    default:
      return null;
  }
}

// The filter's shape is spec 0034 §8.1's.
/**
 * The drill-through list's filter for a coordinate: the result's bound
 * filter, then one condition per member, then the measures' condition, all
 * joined by `and`.
 *
 * @param result - The result drilled from, with its drill facts.
 * @param members - Each dimension's member.
 * @param measures - The measure columns whose conditions are joined by `or`; when one has none, or there are none, nothing is added.
 * @param resolve - Reads a column's path against the result's root.
 * @returns The filter; `null` when nothing restricts the rows.
 * @throws TypeError when the result has no drill facts or a bound text cannot be grouped.
 */
export function ɵtmReportDrillFilter(
  result: TmReportResult,
  members: readonly ɵTmReportDrillMember[],
  measures: readonly number[],
  resolve: (path: string) => TmPathResolution | null,
): string | null {
  const drill = result.drill;
  if (drill === undefined) {
    throw new TypeError('The result offers no drill-through.');
  }
  const conditions: (TmQx | null)[] = [drill.filter === undefined || drill.filter === null ? null : tmQx.raw(drill.filter)];

  // --- One condition per member, in the members' order ---
  for (const member of members) {
    const column = result.columns[member.column]!;
    const resolution = column.path === undefined || column.kind === 'Expression' ? null : resolve(column.path);
    conditions.push(memberCondition(column, drill.terms[member.column] ?? null, member, resolution));
  }

  // --- The measures: the `or` of their conditions, none when any has none ---
  const terms = measures.map((index) => drill.terms[index] ?? null);
  if (terms.length > 0 && terms.every((term) => term !== null)) {
    conditions.push(tmQx.or(...terms.map((term) => tmQx.raw(term!))));
  }
  return conditions.every((condition) => condition === null) ? null : tmQxPrint(tmQx.and(...conditions));
}

/**
 * The members of a summary's row: every key column's values at its
 * ordinals; none for the totals row.
 *
 * @param result - The summary.
 * @param row - The row; `null` for the totals row.
 * @param text - A member's text, from its column and values.
 * @returns The members.
 */
export function ɵtmReportDrillRowMembers(
  result: TmReportResult,
  row: readonly TmJson[] | null,
  text: (column: TmReportColumn, values: readonly TmJson[]) => string,
): ɵTmReportDrillMember[] {
  if (row === null) {
    return [];
  }
  const ordinals = result.table?.columnOrdinals ?? [];
  return result.columns.flatMap((column, index) => {
    if (column.role === 'Measure' || column.kind === 'Image' || column.kind === 'File') {
      return [];
    }
    const values = (ordinals[index] ?? []).map((ordinal) => row[ordinal] ?? null);
    return [{ column: index, values, text: text(column, values) }];
  });
}

/**
 * Drills a summary's row: its key members and the `or` of its measures'
 * conditions. The totals row adds no member. Internal: the table calls it.
 *
 * @param host - The report host.
 * @param injector - The renderer's injector.
 * @param row - The row; `null` for the totals row.
 * @param newTab - Whether it opens in a new tab.
 */
export function ɵtmReportDrillRow(host: TmReportHost, injector: Injector, row: readonly TmJson[] | null, newTab: boolean): void {
  const result = untracked(host.result);
  // The user may have left while this code loaded, and a drill would then take them off the page they went to.
  if (result === undefined || injector.get(DestroyRef).destroyed) {
    return;
  }
  const format = injector.get(ɵTmReportFormat);
  const none = untracked(injector.get(TmLocalization).ɵtext('tm.report.none'));
  const members = ɵtmReportDrillRowMembers(result, row, (column, values) => untracked(() => format.text(column, values)) || none);
  const measures = result.columns.flatMap((column, index) => (column.role === 'Measure' ? [index] : []));
  ɵtmReportDrill(host, injector, { from: 'summary', members, measures, newTab });
}

/**
 * Opens a drill-through: builds the list's filter and URL, refuses a filter
 * the list's query would refuse as too long, emits the host's `drill`, and
 * unless a listener prevented it (or the host only emits, as in an
 * assistant's answer), navigates with the source page in the state, or
 * opens a new tab. Internal: the renderers call it.
 *
 * @param host - The report host.
 * @param injector - The renderer's injector, which reaches the page's context.
 * @param target - The coordinate.
 */
export function ɵtmReportDrill(host: TmReportHost, injector: Injector, target: ɵTmReportDrillTarget): void {
  const result = untracked(host.result);
  const drill = result?.drill;
  if (result === undefined || drill === undefined || !untracked(host.drillable)) {
    return;
  }
  const localization = ɵtmReportOutputStrings(injector);
  const entities = injector.get(TmEntities);
  const telemetry = injector.get(TmTelemetry);
  const record = (outcome: 'ok' | 'too-long'): void => telemetry.event('tm.report.drill', { from: target.from, newTab: target.newTab, outcome });

  // --- The filter; one the list's query would refuse is refused here, in the notice strip ---
  let filter: string | null;
  try {
    filter = ɵtmReportDrillFilter(result, target.members, target.measures, (path) =>
      result.root === undefined ? null : untracked(() => entities.resolve(result.root!, path)),
    );
  } catch (error) {
    // A bound text that cannot be grouped is the server's fault: report it, and open nothing.
    telemetry.error(error, { area: 'tm.report.drill' });
    return;
  }
  const summary = untracked(() => entities.bySegment(drill.segment));
  const limit = summary === undefined ? 0 : untracked(() => entities.get(summary.name)).limits.maxFilterLength;
  if (filter !== null && limit > 0 && filter.length > limit) {
    host.ɵnotify(untracked(localization.ɵtext('tm.reportOutput.tooLong')));
    record('too-long');
    return;
  }

  // --- The URL, the chips and the page to return to ---
  const url = injector.get(TmUrls).list(drill.segment, { filter, ...(drill.columns.length > 0 && { cols: drill.columns }) });
  const chips = untracked(() => chipsOf(host, injector, result, target, localization.ɵtext('tm.reportOutput.measure')()));
  const report = untracked(host.report);
  const mode = untracked(host.mode);
  const router = injector.get(Router);
  // The crumb's title is never empty: an untitled page context falls back to the result's title, then the document's.
  const document = injector.get(DOCUMENT);
  const fromTitle = (mode === 'page' ? undefined : untracked(() => injector.get(TmPageContexts, null)?.current()?.title())) || result.title || document.title;
  const state = {
    tmDrill: { from: 'id' in report ? report.id : 'key' in report ? report.key : null, fromUrl: router.url, fromTitle, chips },
  };

  // --- The event; a listener may keep the host from navigating ---
  let prevented = false;
  const event: TmReportDrillEvent = {
    url,
    segment: drill.segment,
    filter,
    columns: drill.columns,
    chips,
    newTab: target.newTab,
    preventDefault: () => (prevented = true),
    get defaultPrevented(): boolean {
      return prevented;
    },
  };
  host.drill.emit(event);
  record('ok');
  if (prevented || mode === 'assistant') {
    return;
  }
  if (target.newTab) {
    document.defaultView?.open(url, '_blank', 'noopener');
  } else {
    void router.navigateByUrl(url, { state });
  }
}

/**
 * The drill's chips: each member's, "Measure" when its condition applies,
 * then each argument the run had, as displayed; plain text, without bidi
 * controls.
 *
 * @param host - The report host.
 * @param injector - The renderer's injector.
 * @param result - The result drilled from.
 * @param target - The coordinate.
 * @param measureLabel - "Measure".
 * @returns The chips.
 */
function chipsOf(host: TmReportHost, injector: Injector, result: TmReportResult, target: ɵTmReportDrillTarget, measureLabel: string): TmDrillChip[] {
  const format = injector.get(ɵTmReportFormat);
  const names = injector.get(TmDisplayNames);
  const chip = (label: string, value: string): TmDrillChip => ({ label: tmStripBidiControls(label), value: tmStripBidiControls(value) });
  const chips = target.members.map((member) => chip(format.label(result.columns[member.column]!, result.root), member.text));

  // --- The measures, when their condition applies ---
  const terms = target.measures.map((index) => result.drill?.terms[index] ?? null);
  if (terms.length > 0 && terms.every((term) => term !== null)) {
    chips.push(chip(measureLabel, target.measures.map((index) => format.label(result.columns[index]!, result.root)).join(', ')));
  }

  // --- The arguments the run had, by their parameters' labels ---
  const parameters = host.ɵparameters();
  for (const argument of result.arguments) {
    const value = argument.value;
    if (argument.source === 'Omitted' || value === null || value === undefined || value === '') {
      continue;
    }
    const parameter = parameters.find((candidate) => candidate.key.toLowerCase() === argument.key.toLowerCase());
    if (parameter === undefined) {
      chips.push(chip(argument.key, String(value)));
    } else if (parameter.entity !== undefined && (typeof value === 'number' || typeof value === 'string')) {
      chips.push(chip(format.parameterLabel(parameter), names.label(parameter.entity, value as number)() ?? `#${String(value)}`));
    } else {
      chips.push(chip(format.parameterLabel(parameter), format.value(ɵtmReportParameterColumn(parameter), value)));
    }
  }
  return chips;
}
