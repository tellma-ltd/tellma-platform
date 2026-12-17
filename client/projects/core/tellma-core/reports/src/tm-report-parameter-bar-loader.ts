// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

// The parameter bar is a chunk of its own (spec 0034 §4.2), which the
// report host and the report page defer. A page outside this entry point
// that edits its own parameters through the bar, such as a dashboard's
// (spec 0035 §10.3), loads it through this loader, so the chunk stays lazy.

/**
 * Loads the parameter bar, whose `host` input takes a report host or any
 * source of its shape, and whose `compact` input asks for the Parameters
 * button at every width. Internal: the dashboard page renders it.
 *
 * @returns The bar's component.
 */
export function ɵtmReportParameterBar(): Promise<Type<unknown>> {
  return import('./tm-report-parameter-bar').then((module) => module.ɵTmReportParameterBar);
}
