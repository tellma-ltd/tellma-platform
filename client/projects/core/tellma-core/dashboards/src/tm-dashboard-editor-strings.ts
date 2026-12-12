// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The dashboard editor's English strings (spec 0035 §13), under
// `tm.dashboardEditor`: the tiles' grips and edit menus, the layout
// announcements, the editor's actions and empty canvas, the gallery, the
// widget dialog and the settings dialog. They ship with the editor's chunk,
// so viewing a dashboard carries none of them. The Arabic is in
// @tellma/locale-ar/dashboard-editor-strings.

/** The dashboard editor's English strings, merged under `tm.dashboardEditor`. */
export const TM_DASHBOARD_EDITOR_STRINGS_EN = {
  canvas: 'Layout of {title}',
  grip: 'Move or resize {title}',
  editWidget: 'Edit widget…',
  move: 'Move',
  moveUp: 'Up',
  moveDown: 'Down',
  toStart: 'To start',
  toEnd: 'To end',
  size: 'Size',
  quarter: 'Quarter',
  third: 'Third',
  half: 'Half',
  twoThirds: 'Two thirds',
  fullWidth: 'Full width',
  taller: 'Taller',
  shorter: 'Shorter',
  remove: 'Remove',
  placed: '{title}: row {row}, column {column}, {w, plural, one {# column} other {# columns}} by {h, plural, one {# row} other {# rows}}.',
  cantMove: "Can't move further.",
  added: 'Added {title}.',
  removed: 'Removed {title}.',
  addWidget: 'Add widget',
  settings: 'Dashboard settings',
  first: 'Add your first widget',
  firstLine: 'Reports, lists and other widgets show here, side by side.',
  done: 'Done',
  loadFailed: "This part of the editor couldn't be loaded.",
  gallery: {
    kinds: 'Kind of widget',
    reports: 'Reports',
    other: 'Other',
    builtIn: 'Built-in',
    saved: 'Saved reports',
    search: 'Search saved reports',
    noBuiltIn: 'No built-in report is available to you',
    noSaved: 'No saved report matches',
    noOther: 'No other widget is available to you',
    failed: "The saved reports couldn't be loaded.",
  },
  widget: {
    refresh: 'Refresh',
    dashboardDefault: '{n, select, never {Dashboard default (never)} other {Dashboard default ({n} min)}}',
    every: 'Every … minutes',
    minutes: 'Minutes',
    parameters: 'Parameters',
    same: 'Same as dashboard parameter {label}',
    parameter: 'Dashboard parameter…',
    fixed: 'Fixed value',
    reportDefault: 'Report default',
    which: 'Dashboard parameter for {label}',
    needsValue: '{label} is required and has no default: take it from a required dashboard parameter or a fixed value.',
    needsFixed: '{label} is required: enter its fixed value.',
    noParameter: 'This dashboard has no parameter to feed {label}.',
    settingsFailed: "This widget's settings couldn't be loaded.",
  },
  parameters: {
    list: 'Parameters',
    add: 'Add parameter',
    none: 'No parameters yet',
    key: 'Key',
    label: 'Label',
    labelSlot: 'Label ({language})',
    type: 'Type',
    entity: 'Entity',
    noEntity: 'None',
    required: 'Required',
    display: 'Display',
    decimals: 'Decimals',
    grouping: 'Group digits',
    dateStyle: 'Date style',
    calendar: 'Calendar',
    viewerCalendar: "The viewer's",
    choices: 'Choices',
    addChoice: 'Add choice',
    choiceValue: 'Value',
    removeChoice: 'Remove choice {value}',
    remove: 'Remove {label}',
    bound: '{label} feeds {tiles}. Removing it lets them take their report defaults.',
    needed: "{label} feeds {tiles}, whose required parameters have no default. Give them another source before removing it.",
    stranded: "{tiles} can't follow a key that is empty or another parameter's, and still take {key}.",
    removeAnyway: 'Remove anyway',
    keep: 'Keep',
    types: {
      Numeric: 'Number',
      String: 'Text',
      Bool: 'Yes or no',
      Date: 'Date',
      DateTime: 'Date and time',
      DateTimeOffset: 'Date and time with offset',
      Guid: 'Unique identifier',
    },
    displays: {
      number: 'Number',
      integer: 'Whole number',
      percent: 'Percent',
      monthName: 'Month name',
      weekdayName: 'Weekday name',
      enum: 'Labels',
      text: 'Text',
      bool: 'Yes or no',
      date: 'Date',
    },
    dateStyles: {
      numeric: 'Numeric',
      medium: 'Medium',
      long: 'Long',
    },
    calendars: {
      gc: 'Gregorian',
      uq: 'Umm al-Qura',
      et: 'Ethiopian',
    },
  },
} as const satisfies TmStringTree;

/**
 * Registers the dashboard editor's strings. Internal: the editor, its
 * gallery and its dialogs call it as they are created.
 *
 * @param injector - An injector of the app.
 * @returns The localization service.
 */
export function ɵtmDashboardEditorStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('dashboardEditor', TM_DASHBOARD_EDITOR_STRINGS_EN);
  return localization;
}
