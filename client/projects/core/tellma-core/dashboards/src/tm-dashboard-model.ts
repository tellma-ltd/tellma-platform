// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardParameter, TmDashboardWidgetModel, TmJson, TmJsonObject, TmReportRef, TmTextSlots } from '@tellma/core';
import { ɵtmSlotName } from '@tellma/core/private';

// A stored dashboard as the grid lays it out (spec 0035 §8.1, §12.1): its
// widgets' rows map to the widget model (key `w{id}`, or `n{index}` for an
// unsaved row; the title and description slots; the report by id or key;
// the settings parsed), its parameters parse from their JSON, and its
// refresh interval is read as is. Invalid JSON never fails the page: a
// dashboard whose parameters do not parse has none, and a widget whose
// settings do not parse renders as not available.

/** A stored dashboard as the grid and its page read it. */
export interface TmDashboardModel {
  /** The dashboard's parameters, in the bar's order; none when its JSON does not parse. */
  readonly parameters: readonly TmDashboardParameter[];
  /** How often its tiles refresh, in minutes; `null` when they never refresh on their own. */
  readonly refreshMinutes: number | null;
  /** Its widgets, as stored. */
  readonly widgets: readonly TmDashboardWidgetModel[];
}

/** The widgets whose settings did not parse, which the grid renders as not available. */
const invalid = new WeakSet<TmDashboardWidgetModel>();

/**
 * Whether a widget's stored settings did not parse. Internal: the grid
 * renders such a widget as not available.
 *
 * @param widget - The widget.
 * @returns Whether its settings are invalid.
 */
export function ɵtmWidgetInvalid(widget: TmDashboardWidgetModel): boolean {
  return invalid.has(widget);
}

/**
 * A stored JSON text, parsed.
 *
 * @param text - The text; `null` or absent for none.
 * @param failed - Hears that the text does not parse.
 * @returns The value; `undefined` for none, and for a text that does not parse.
 */
function parse(text: unknown, failed?: () => void): TmJson | undefined {
  try {
    return typeof text === 'string' ? (JSON.parse(text) as TmJson) : undefined;
  } catch {
    failed?.();
    return undefined;
  }
}

/**
 * A stored value that is a number.
 *
 * @param value - The value.
 * @returns The number; `null` for anything else.
 */
function numberOf(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

/**
 * An optional member of a widget's model, which is absent rather than `undefined`.
 *
 * @param name - The member's name.
 * @param value - Its value; `undefined` for none.
 * @returns The member alone, or an empty object.
 */
function optional<T>(name: string, value: T | undefined): Record<string, T> {
  return value === undefined ? {} : { [name]: value };
}

/**
 * A row's multilingual text, in the content slots.
 *
 * @param row - The row.
 * @param name - The text's group, such as `title`.
 * @returns The slots; `undefined` when none has text.
 */
function slots(row: TmJsonObject, name: string): TmTextSlots | undefined {
  const texts = ([1, 2, 3] as const).map((slot) => row[ɵtmSlotName(name, slot)]).map((text) => (typeof text === 'string' && text !== '' ? text : null));
  return texts.some((text) => text !== null) ? (texts as unknown as TmTextSlots) : undefined;
}

/**
 * Maps a stored dashboard to what the grid lays out: its parameters, its
 * refresh interval and its widgets.
 *
 * @param entity - The dashboard's row, as `dashboards/get` returns it, with its widgets.
 * @returns The model.
 *
 * @example
 * ```ts
 * const model = computed(() => tmDashboardModel(details.model()));
 * // <tm-dashboard-grid [widgets]="model().widgets" [dashboardParameters]="model().parameters" />
 * ```
 */
export function tmDashboardModel(entity: TmJsonObject): TmDashboardModel {
  // --- The parameters: an array, else none ---
  const parameters = parse(entity['parametersJson']);
  const rows = Array.isArray(entity['widgets']) ? (entity['widgets'] as readonly TmJsonObject[]) : [];
  return {
    parameters: Array.isArray(parameters) ? (parameters as unknown as TmDashboardParameter[]) : [],
    refreshMinutes: numberOf(entity['refreshMinutes']),
    widgets: rows.map((row, index) => {
      // --- Each widget: its key, report, texts, place and settings ---
      const id = numberOf(row['id']) ?? 0;
      const reportId = numberOf(row['reportId']);
      const reportKey = row['reportKey'];
      const place = (name: string): number => Number(row[name]);
      let broken = false;
      const settings = parse(row['settingsJson'], () => (broken = true));
      const report: TmReportRef | undefined = reportId !== null ? { id: reportId } : typeof reportKey === 'string' ? { key: reportKey } : undefined;
      const widget: TmDashboardWidgetModel = {
        key: id > 0 ? `w${id}` : `n${index}`,
        type: String(row['type']),
        ...optional('report', report),
        ...optional('title', slots(row, 'title')),
        ...optional('description', slots(row, 'description')),
        x: place('x'),
        y: place('y'),
        w: place('w'),
        h: place('h'),
        refreshMinutes: numberOf(row['refreshMinutes']),
        ...optional('settings', settings),
      };
      if (broken) {
        invalid.add(widget);
      }
      return widget;
    }),
  };
}
