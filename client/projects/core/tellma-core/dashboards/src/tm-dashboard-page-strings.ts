// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The dashboard page's English strings (spec 0035 §10.3, §11.3, §12.2,
// §12.3, §12.4), under `tm.dashboardPage`: its actions' labels, the bar's
// placeholder, the forced refresh's announcements, the empty state and
// present mode's actions. They ship with the page's chunk, so the home page
// carries none of them. The Arabic is in @tellma/locale-ar/dashboards-strings.

/** The dashboard page's English strings, merged under `tm.dashboardPage`. */
export const TM_DASHBOARD_PAGE_STRINGS_EN = {
  share: 'Share',
  present: 'Present',
  refresh: 'Refresh',
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  linkCopyFailed: "The link couldn't be copied",
  fullscreen: 'Full screen',
  exitPresentation: 'Exit presentation',
  refreshing: 'Refreshing the dashboard',
  refreshed: 'Dashboard updated',
  reportDefault: 'Report default',
  empty: 'This dashboard has no widgets yet',
  addWidgets: 'Add widgets',
  editorFailed: "The editor couldn't be loaded.",
} as const satisfies TmStringTree;

/**
 * Registers the dashboard page's strings. Internal: the page calls it as
 * it is created.
 *
 * @param injector - The page's injector.
 * @returns The localization service.
 */
export function ɵtmDashboardPageStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('dashboardPage', TM_DASHBOARD_PAGE_STRINGS_EN);
  return localization;
}
