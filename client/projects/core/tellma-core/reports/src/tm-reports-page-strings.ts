// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The reports page's English strings (spec 0034 §11): its tabs' empty
// states, the Standard badge and the launcher line, under `tm.reportList`;
// the no-matches state is the search page's own. They ship with the page's
// results chunk. The Arabic is in @tellma/locale-ar/reports-strings.

/** The reports page's English strings, under `tm.reportList`. */
export const TM_REPORTS_PAGE_STRINGS_EN = {
  standard: 'Standard',
  empty: {
    all: 'No reports yet',
    mine: "You haven't created a report yet",
    shared: 'Nothing has been shared with you yet',
    newReport: 'New report',
  },
  launcher: 'Built-in reports are in the launcher',
} as const satisfies TmStringTree;

/**
 * Registers the strings under `tm.reportList`; only the first call registers.
 *
 * @param injector - An injector that reaches the app's localization.
 * @returns The localization service, to read them through.
 */
export function ɵtmReportsPageStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('reportList', TM_REPORTS_PAGE_STRINGS_EN);
  return localization;
}
