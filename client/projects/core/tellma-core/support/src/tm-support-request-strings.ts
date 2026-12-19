// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization, TmStringTree } from '@tellma/core';

// The English strings of the support request details page (spec 0026
// §12.5), under `tm.supportRequest`: the header fields' own labels, the
// versions' badge, the downloads, and the diagnostic file's summary. They
// ship in the page body's chunk, which registers them; the record's other
// labels are Core's shared resources. The Arabic is in @tellma/locale-ar's
// support strings.

/** The scope of the support request page's strings under `tm`. */
const SCOPE = 'supportRequest';

/** The support request page's English strings, under `tm.supportRequest`; a language pack carries the same tree. */
export const TM_SUPPORT_REQUEST_STRINGS_EN = {
  number: 'Number',
  sent: 'Sent',
  from: 'From',
  differs: 'Differs',
  noMessage: 'No message.',
  downloadDump: 'Download diagnostic file',
  downloadScreenshot: 'Download screenshot',
  downloadFailed: "Couldn't download the file.",
  summary: 'Diagnostic summary',
  unreadable: "The diagnostic file can't be read.",
  openScreenshot: 'Open the screenshot',
  noScreenshot: 'No screenshot.',
  errors: 'Errors',
  noErrors: 'No errors were captured.',
  slow: 'Slow requests',
  noSlow: 'No slow requests.',
  browser: 'Browser',
  viewport: '{width} × {height} at {dpr}x',
  locale: 'Language and region',
  calendar: 'Calendar',
  timeZone: 'Time zone',
  theme: 'Theme',
  seconds: '{value} s',
} as const satisfies TmStringTree;

/**
 * Registers the support request page's strings, once per app; a later call does nothing.
 *
 * @param l10n - The app's localization.
 */
export function tmRegisterSupportRequestStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings(SCOPE, TM_SUPPORT_REQUEST_STRINGS_EN);
}
