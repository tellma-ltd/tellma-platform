// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Injector } from '@angular/core';
import { TmLocalization, type TmStringTree } from '@tellma/core';

// The report pages' English strings (spec 0034 §10.1, §10.2): the About
// popover and the action bar's labels, under `tm.reportPage`. They ship with
// the pages' body chunk, so a report in a card or a tile carries none of
// them. The Arabic is in @tellma/locale-ar/reports-strings.

/** The report pages' English strings, under `tm.reportPage`. */
export const TM_REPORT_PAGE_STRINGS_EN = {
  about: 'About this report',
  kind: {
    List: 'List',
    Summary: 'Summary',
    Pivot: 'Pivot',
    Chart: 'Chart',
  },
  standard: 'Standard',
  builtIn: 'Built-in',
  roles: 'Access to it is granted through roles.',
  securable: 'Permission: {name}',
  whoHasThis: 'Who has this',
  share: 'Share',
  refresh: 'Refresh',
  export: 'Export',
  showAsTable: 'Show as table',
  edit: 'Edit',
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  linkCopyFailed: "The link couldn't be copied",
} as const satisfies TmStringTree;

/**
 * Registers the strings under `tm.reportPage`; only the first call registers.
 *
 * @param injector - An injector that reaches the app's localization.
 * @returns The localization service, to read them through.
 */
export function ɵtmReportPageStrings(injector: Injector): TmLocalization {
  const localization = injector.get(TmLocalization);
  localization.ɵregisterStrings('reportPage', TM_REPORT_PAGE_STRINGS_EN);
  return localization;
}
