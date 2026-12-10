/**
 * Public API Surface of @tellma/core/reports — the report host, which runs
 * a stored, coded or inline report and renders its parameter bar, output,
 * states and footer in every placement (a report page, a details card, a
 * dashboard tile, an assistant's answer); the parameter field and the URL
 * codec of a report's arguments, which a dashboard's bar shares; and the
 * report cell, which renders one value as the report tables do. It loads with the first page that shows a report,
 * never on the first frame.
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

