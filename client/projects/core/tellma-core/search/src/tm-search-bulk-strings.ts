// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The selection bar's and the bulk actions' own English strings, under
// `tm.searchBulk` (spec 0030 §12). The bar registers them as its chunk first
// runs, so they ship with the bar rather than with the search route. A
// locale pack's table holds their translations under the same keys.

/**
 * The selection bar's and the bulk actions' English strings, under
 * `tm.searchBulk`. Internal: the selection bar registers them.
 */
export const ɵTM_SEARCH_BULK_STRINGS_EN = {
  // The bar: the count, in full and below sm, the Actions menu, and Cancel selection's name and short label.
  selected: '{n, plural, one {# item selected} other {# items selected}}',
  selectedShort: '{n, number} selected',
  actions: 'Actions',
  clear: 'Cancel selection',
  cancel: 'Cancel',
  // The Actions menu's items.
  export: 'Export',
  exportForImport: 'Export for import',
  activate: 'Activate',
  deactivate: 'Deactivate',
  delete: 'Delete',
  deleteTree: 'Delete with descendants',
  // The assistant's way to change the selection.
  select: 'Select rows',
  // Why every action is disabled over too large a selection.
  tooMany: 'Select at most {max, number} items',
  // The questions the deletes ask first.
  confirmDelete: 'Delete {n, plural, one {# item} other {# items}}?',
  confirmDeleteTree: 'Delete {n, plural, one {# item and everything under it} other {# items and everything under them}}?',
  cannotUndo: 'This cannot be undone.',
  // What a success announces.
  activated: '{n, plural, one {# item activated.} other {# items activated.}}',
  deactivated: '{n, plural, one {# item deactivated.} other {# items deactivated.}}',
  deleted: '{n, plural, one {# item deleted.} other {# items deleted.}}',
  ran: '{n, plural, one {{action} ran on # item.} other {{action} ran on # items.}}',
  // The dialogs of an all-or-nothing refusal, which list the rows.
  notFound: '{n, plural, one {# item no longer exists} other {# items no longer exist}}',
  notFoundMessage: 'They were deleted, or you can no longer see them. Nothing was changed.',
  inUse: '{n, plural, one {# item is in use} other {# items are in use}}',
  inUseMessage: 'Other records use them, so nothing was deleted.',
} as const satisfies TmStringTree;
