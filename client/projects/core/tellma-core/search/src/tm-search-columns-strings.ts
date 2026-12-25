// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The column editor's own English strings, under `tm.searchColumns`. The
// editor registers them as its chunk first runs, so they ship with the
// editor rather than with the search route; its title, "Choose columns",
// stays under `tm.search` with the Columns button that shares it. A locale
// pack's table holds their translations under the same keys.

/**
 * The column editor's English strings, under `tm.searchColumns`. Internal:
 * the column editor registers them.
 */
export const ɵTM_SEARCH_COLUMNS_STRINGS_EN = {
  // The header's count, and the panes: the tabs below sm and each pane's name.
  count: '{count, plural, one {# shown} other {# shown}}',
  panes: 'Columns',
  available: 'Available',
  shown: 'Shown',
  availableColumns: 'Available columns',
  shownColumns: 'Shown columns',
  // A shown expression column's edit button.
  edit: 'Edit {label}',
  // The 51st column, refused and announced.
  limit: 'You can show up to {max} columns',
  // The expression form: its opener, the editor's name, why Add is disabled, and its buttons.
  addExpression: 'Add expression',
  expression: 'Expression',
  oneValue: 'An expression column shows one value, with no parameters.',
  alreadyShown: 'This expression is already shown.',
  fieldShown: 'This field is already shown: it is checked under Available.',
  shownAsExpression: '{label} is already shown as an expression column.',
  add: 'Add',
  save: 'Save',
  cancel: 'Cancel',
  // The footer.
  resetToDefault: 'Reset to default',
  done: 'Done',
} as const satisfies TmStringTree;
