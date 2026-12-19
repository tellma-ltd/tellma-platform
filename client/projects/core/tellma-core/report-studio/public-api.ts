/**
 * Public API Surface of @tellma/core/report-studio — the report studio:
 * a stored report's definition in a dark panel beside its live preview,
 * the details host's body in both of its modes. `TmReportStudio` is the
 * stored reports' create hatch, at `/{t}/reports/new`, and
 * `TmReportStudioPage` is the studio's edit page, at
 * `/{t}/reports/{id}/studio`. The primary's declarations load them with
 * import() when a route opens, so no page loads the studio until then.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { TmReportStudio } from './src/tm-report-studio';
export { TmReportStudioPage } from './src/tm-report-studio-page';
