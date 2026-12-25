// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmDashboardParameter, TmJson, TmJsonObject, TmReportDocument, TmReportKind, TmReportParameter, TmWidgetReportSummary } from '@tellma/core';

// What the editor, its gallery and its widget dialog share about a report
// widget's report: a stored report's summary read from its row, as the
// gallery reads a picked report and the editor reads a report that the
// `view` extra does not describe (a copy's tiles, a restored draft's new
// ones); and the rule a required report parameter's source must meet,
// the server's own (spec 0035 §5.3 rule 3), so the editor opens the dialog
// for, and the dialog refuses, what a Save would refuse.

/**
 * A stored report's summary, with the parameters its definition declares.
 * Internal: the editor and its gallery read it from `reports/get`.
 *
 * @param row - The report's row, as `reports/get` returns it.
 * @returns The summary.
 */
export function ɵtmReportSummary(row: TmJsonObject): TmWidgetReportSummary {
  const definition = row['definitionJson'];
  let document: TmReportDocument | undefined;
  try {
    document = typeof definition === 'string' ? (JSON.parse(definition) as TmReportDocument) : undefined;
  } catch {
    document = undefined;
  }
  const text = (name: string): string | null => (typeof row[name] === 'string' ? row[name] : null);
  return {
    id: Number(row['id']),
    title1: text('title1') ?? '',
    title2: text('title2'),
    title3: text('title3'),
    kind: (text('kind') ?? 'List') as TmReportKind,
    root: text('root') ?? '',
    parameters: document?.parameters ?? [],
    isActive: row['isActive'] !== false,
    readable: true,
  };
}

/**
 * Whether a Save refuses a report parameter's source: a required parameter
 * without a default takes only a non-null fixed value or a required
 * dashboard parameter, since an unset optional one sends nothing; and a
 * stored report's run refuses a sent `null`, so its required parameters
 * take no fixed `null`, default or not. Internal: the editor and its widget
 * dialog share it.
 *
 * @param parameter - The report's parameter.
 * @param source - Its source, as `ɵtmWidgetSources` gives it: a fixed value, a dashboard parameter, or `undefined` for none.
 * @param stored - Whether the report is a stored one, not a coded one.
 * @returns Whether the source is refused.
 *
 * @example
 * ```ts
 * ɵtmRefusedSource({ key: 'AsOf', required: true }, { key: 'AsOf', type: 'Date' }, true); // true: the dashboard parameter is optional
 * ```
 */
export function ɵtmRefusedSource(parameter: TmReportParameter, source: { readonly value: TmJson } | TmDashboardParameter | undefined, stored: boolean): boolean {
  const unfed = parameter.default === undefined && parameter.hasDefault !== true;
  // A fixed null sends nothing: a coded report's run applies its default (spec 0035 §5.3 rule 3, DashboardRules.CheckBindings).
  return parameter.required === true && (source !== undefined && 'value' in source ? source.value === null && (stored || unfed) : unfed && source?.required !== true);
}
