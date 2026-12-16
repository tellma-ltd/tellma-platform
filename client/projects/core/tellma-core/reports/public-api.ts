/**
 * Public API Surface of @tellma/core/reports — the report host, which runs
 * a stored, coded or inline report and renders its parameter bar, output,
 * states and footer in every placement (a report page, a details card, a
 * dashboard tile, an assistant's answer); the parameter field and the URL
 * codec of a report's arguments, which a dashboard's bar shares; the report
 * cell, which renders one value as the report tables do; and the report
 * pages: a stored report's page, a coded report's page and the reports
 * page's results, each a thin shell over a chunk of its own. It loads with
 * the first page that shows a report, never on the first frame.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The report host and what renders inside it.
export { TmReportHost, type ɵTmReportBarSeam, type ɵTmReportScroll, type ɵTmReportWidths } from './src/tm-report-host';
export { TmReportParameterField } from './src/tm-report-parameter-field';
export { type ɵTmReportBarSource } from './src/tm-report-parameter-bar';
export { ɵtmReportParameterBar } from './src/tm-report-parameter-bar-loader';
export { tmReportArgsFromUrl, tmReportArgsToUrl } from './src/tm-report-args-url';
export {
  injectTmReportHost,
  type TmReportDrillEvent,
  type TmReportExpansion,
  type TmReportHostMode,
  type TmReportOverlay,
  type TmReportRefresh,
} from './src/tm-report-context';
export { TmReportCell } from './src/tm-report-cell';
export { ɵinjectTmReportVisible } from './src/tm-report-visible';
// The format members each display takes, which the report studio and the
// dashboard's settings offer; not for app code.
export { ɵTM_REPORT_DECIMAL_DISPLAYS, ɵTM_REPORT_GROUPED_DISPLAYS, ɵTM_REPORT_MAX_DECIMALS } from './src/tm-report-format';

// The report pages: the core.Report declaration's details and search hatches, and the coded report route's page.
export { TmCodedReportPage, TmReportPage } from './src/tm-report-page';
export { TmReportsPage } from './src/tm-reports-page';

