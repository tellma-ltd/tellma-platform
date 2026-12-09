// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The import result view's own English strings, under `tm.importResult`
// (spec 0030 §13.3). The view registers them as it is created, so they ship
// with this entry point rather than with the first frame, and both the
// search page's import dialog and the Imports page read them. A locale
// pack's table holds their translations under the same keys.

/**
 * The import result view's English strings, under `tm.importResult`.
 * Internal: the view registers them.
 */
export const ɵTM_IMPORT_RESULT_STRINGS_EN = {
  // While the import runs, and once its job reports how far it has come; `{percent}` is formatted, such as "40%".
  running: 'Importing…',
  runningPercent: 'Importing… {percent}',
  // A completed import's counts: the parent rows, then the child rows when any changed.
  counts: '{inserted, number} added, {updated, number} updated',
  children: 'Child rows: {inserted, number} added, {updated, number} updated, {deleted, number} deleted',
  // A failed import's count of errors, and the rows past the first ones the table lists.
  errors: '{n, plural, one {# error} other {# errors}}',
  more: 'and {n, number} more',
  // The warnings a completed import reported.
  warnings: 'Warnings',
  // The table's column headers, which Copy errors also writes.
  sheet: 'Sheet',
  row: 'Row',
  column: 'Column',
  message: 'Message',
  copy: 'Copy errors',
  // One line per run of rows an import committed before it stopped.
  committed: 'Rows {from}–{to} were saved before the import stopped.',
} as const satisfies TmStringTree;
