// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The import dialog's check step's English strings, under
// `tm.searchImportCheck` (spec 0030 §13.3). The step registers them as its
// chunk first runs, so they ship with it rather than with the dialog's
// first step. A locale pack's table holds their translations under the same
// keys.

/**
 * The import check step's English strings, under `tm.searchImportCheck`.
 * Internal: the step registers them.
 */
export const ɵTM_IMPORT_CHECK_STRINGS_EN = {
  // What the file holds: its rows, its sheets and its columns.
  rows: '{n, plural, one {# row} other {# rows}} to import',
  sheetRows: '{n, plural, one {# row} other {# rows}}',
  sheetParent: 'Main sheet',
  sheetChild: 'Child rows',
  sheetManifest: 'Import details',
  sheetIgnored: 'Not imported',
  sheetDuplicate: 'Duplicate sheet, not imported',
  columns: 'Columns',
  column: 'Column',
  importsInto: 'Imports into',
  columnIgnored: 'Not imported',
  columnDuplicate: 'Duplicate column, not imported',
  columnServerOwned: 'Set by the system, not imported',
  columnChoice: 'What column {column} holds',
  ignore: 'Ignore',
  ignoreUnmapped: 'Ignore every unmapped column',
  unresolved: 'Choose what each unmapped column holds, or ignore it.',
  warnings: 'Warnings',
  at: '{sheet}, row {row}: {message}',
  // The mode, and the row key the update modes match rows by.
  mode: 'What to do',
  insert: 'Add new rows',
  update: 'Update existing rows',
  upsert: 'Add and update',
  rowKey: 'Match rows by',
  // A large file's import: it runs in the background, whole or in parts, or the file must be split.
  background: 'This file is large, so it imports in the background.',
  parts: 'This file is large. Nothing is imported yet: Import saves its rows in parts, in the background.',
  split: 'This file is too large. Split it into smaller files and import them here.',
  atomic: 'All or nothing',
  atomicHint: 'Save no row unless every row can be saved.',
  // The step's own button.
  import: 'Import',
} as const satisfies TmStringTree;
