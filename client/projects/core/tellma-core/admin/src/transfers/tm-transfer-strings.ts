// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmLocalization, TmStringTree } from '@tellma/core';

// The English strings of the Exports and Imports pages' details (spec 0032
// §11), under `tm.admin.exports`, `tm.admin.imports` and, for what both
// pages and the JSON field share, `tm.admin.transfers`. The pages' chunks
// register them, so the admin entry point, which every admin page loads,
// carries none of them; the empty states' copy, which the search page
// shows before any of these chunks loads, is the server's (`Core_Export_Empty`,
// `Core_Import_Empty`), so no bundle carries it. A language's table that
// holds a key wins over them.

/** What both pages and the JSON field share, under `tm.admin.transfers`. */
export const TM_TRANSFER_STRINGS_EN = {
  // The collapsed card that holds the request as the server stored it.
  request: 'Request',
  // A JSON value longer than its collapsed height, and its way back.
  showAll: 'Show all',
  showLess: 'Show less',
} as const satisfies TmStringTree;

/** The export page's own strings, under `tm.admin.exports`. */
export const TM_EXPORT_STRINGS_EN = {
  // The primary link that downloads the exported file.
  download: 'Download',
} as const satisfies TmStringTree;

/** The import page's own strings, under `tm.admin.imports`. */
export const TM_IMPORT_STRINGS_EN = {
  // The card over what the import came to.
  result: 'Result',
  // A stopped import's warning, above its result.
  stopped: "This import was stopped. The rows listed as saved stay saved, and the rest of the file wasn't imported.",
  // A job that ended with no result, in the result's place, and the link to its page.
  cancelled: 'This import was stopped before any rows were imported.',
  failed: 'This import ended with an error. Rows saved before the error stay saved.',
  viewJob: 'View job',
  // An import paused on warnings; anyone but its initiator also reads whom it waits for, `{name}` the initiator's name.
  pending: 'This import is paused until its warnings are confirmed.',
  waitingFor: 'Waiting for {name}.',
  // The initiator's warnings, when their read fails.
  warningsFailed: "Couldn't load the warnings.",
  // Stop, and the question it asks first.
  stop: 'Stop import',
  stopTitle: 'Stop this import?',
  stopMessage: "Rows already saved stay saved. The rest of the file won't be imported.",
  keepRunning: 'Keep running',
  // The polite announcements of the job's status changes; `{message}` says what failed, such as "3 errors".
  finished: 'Import finished.',
  failedWith: 'Import failed: {message}',
  errorCount: '{n, plural, one {# error} other {# errors}}',
  failedPlain: 'Import failed.',
  stoppedNow: 'Import stopped.',
  awaiting: 'Import waiting for confirmation.',
} as const satisfies TmStringTree;

/**
 * Registers the Exports and Imports pages' English strings, once: the
 * scopes' dotted names place them beside the other `tm.admin` keys, which a
 * flat merge leaves in place.
 *
 * @param l10n - The localization service.
 */
export function tmRegisterTransferStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings('admin.transfers', TM_TRANSFER_STRINGS_EN);
  l10n.ɵregisterStrings('admin.exports', TM_EXPORT_STRINGS_EN);
  l10n.ɵregisterStrings('admin.imports', TM_IMPORT_STRINGS_EN);
}
