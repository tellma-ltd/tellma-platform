// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The strings that only the lazily loaded parts of a report's output read:
// a refused drill-through and its "Measure" chip, and an export's progress.
// They ship with those parts' chunks, under their own scope, so the entry
// point's first chunk carries none of them.

/**
 * The English strings of a report's drill-through and export, merged under
 * `tm.reportOutput` the first time either runs.
 */
export const TM_REPORT_OUTPUT_STRINGS_EN = {
  tooLong: 'This selection is too detailed to open as a list. Narrow the report first.',
  measure: 'Measure',
  received: '{size} received',
} as const satisfies TmStringTree;

/**
 * Registers the strings under `tm.reportOutput`; only the first call
 * registers.
 *
 * @param injector - An injector that reaches the app's localization.
 * @returns The localization service, to read them through.
 */
export function ɵtmReportOutputStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('reportOutput', TM_REPORT_OUTPUT_STRINGS_EN);
  return localization;
}
