// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

// The details page's English strings (spec 0031 §3.4, §5.1–§5.4, §6, §10.1, §11.2, §12),
// merged under `tm.details` when the page first renders. A language pack
// carries the same tree; the Arabic one is @tellma/locale-ar/details-strings.

/** The details page's English strings, merged under `tm.details` when the page is first created; a language pack carries the same tree. */
export const TM_DETAILS_STRINGS_EN = {
  edit: 'Edit',
  create: 'New',
  save: 'Save',
  cancel: 'Cancel',
  refresh: 'Refresh',
  actions: 'Actions',
  active: 'Active',
  inactive: 'Inactive',
  unsaved: 'Unsaved changes',
  loading: 'Loading',
  editing: 'Editing {name}',
  pickerTitle: '{entity} › {record}',
  saved: 'Saved',
  uploadsFailed: "Nothing was saved: a file didn't upload.",
  refreshFailed: "This record couldn't be refreshed. Your changes are kept.",
  draftFailed: "Your unsaved changes couldn't be loaded. They are kept: reload the page to try again.",
  retry: 'Try again',
  stepUp: "Saving asks you to confirm it's you.",
  dismiss: 'Dismiss',
  discard: {
    title: 'Discard changes?',
    message: 'Your changes to this record will be lost.',
    confirm: 'Discard changes',
    keep: 'Keep editing',
  },
  outsideFilter: "Your “{permission}” permission doesn't cover this record.",
  readOnly: 'Read only',
  hasErrors: '{label}, has errors',
  audit: 'Audit info',
  aside: 'Related information',
  editorFailed: "This field couldn't be loaded for editing.",
  listEditorFailed: "This list couldn't be loaded for editing.",
  total: 'Total {label}',
  totals: 'Totals',
  tableFailed: "This table couldn't be loaded.",
  noFiles: 'No files',
  filesFailed: "These files couldn't be loaded.",
  fileRefused: '{name}: {message}',
  uploading: 'Uploading {name}',
  previous: 'Previous record',
  next: 'Next record',
  assisted: 'Filled in by the assistant',
  moreActions: 'More actions',
} as const satisfies TmStringTree;
