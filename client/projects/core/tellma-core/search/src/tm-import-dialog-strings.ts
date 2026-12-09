// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The import dialog's own English strings, under `tm.searchImport` (spec
// 0030 §13.3): its title, the file step, the result step's buttons and the
// buttons the steps share. The dialog registers them as its chunk first
// runs, so they ship with the dialog rather than with the search route; the
// check step's ship with it, under `tm.searchImportCheck`. A locale pack's
// table holds their translations under the same keys.

/**
 * The import dialog's English strings, under `tm.searchImport`. Internal:
 * the dialog registers them.
 */
export const ɵTM_IMPORT_DIALOG_STRINGS_EN = {
  // The dialog's title, over the entity's plural label.
  title: 'Import {plural}',
  // The file step: what to do, the template, the upload, the step-up note and the inspection.
  choose: 'Choose an Excel workbook (.xlsx) to import.',
  template: 'Download the template',
  uploading: 'Uploading {name}…',
  sensitive: "You'll be asked to confirm it's you.",
  checking: 'Checking the file…',
  // The buttons.
  cancel: 'Cancel',
  importAnyway: 'Import anyway',
  back: 'Back',
  another: 'Choose another file',
  done: 'Done',
} as const satisfies TmStringTree;
