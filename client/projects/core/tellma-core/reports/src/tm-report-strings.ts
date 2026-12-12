// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringTree } from '@tellma/core';

/**
 * The report host's English strings, merged under `tm.report` when the
 * entry point's first component is created: the output's states, the
 * calculation error's reasons, the footer, the notice strip and the
 * parameter bar.
 */
export const TM_REPORT_STRINGS_EN = {
  loading: 'Loading the report',
  reloading: 'Updating the report',
  stillRunning: 'Still running…',
  cancel: 'Cancel',
  dismiss: 'Dismiss',
  edit: 'Edit',
  total: 'Total',
  none: '(None)',
  waiting: {
    title: 'Fill in the required parameters',
    names: 'Needed: {names}',
    widget: 'This widget needs a value for {label}.',
    fillIn: 'Fill in',
  },
  parameters: {
    title: 'Parameters',
    reset: 'Reset',
    apply: 'Apply',
    any: 'Any',
    yes: 'Yes',
    no: 'No',
    default: 'Default',
    required: 'Required',
    invalid: 'This value is not valid.',
    summary: '{label}: {value}',
  },
  notSaved: 'Available after saving',
  noData: 'No data for these parameters',
  tooMuch: {
    title: 'This report returns too much data to show',
    hint: 'Add a filter or narrow the parameters.',
  },
  needsFixing: {
    title: 'This report no longer runs',
    hint: 'A field it uses has changed.',
  },
  measureFailed: {
    title: "A measure couldn't be calculated",
    divideByZero: '{measure} divides by zero at {cell}. Guard it with if(…).',
    divideByZeroRows:
      '{measure} divides by zero in some rows. Guard the division with if(…). If it is inside an aggregate, put the if inside: sum(if(Qty = 0, 0, Amount / Qty)).',
    overflow: '{measure} is too large at {cell}.',
    overflowRows: '{measure} is too large in some rows.',
    calculation: 'A calculation',
  },
  cancelled: {
    title: 'The report was stopped',
    runAgain: 'Run again',
  },
  footer: {
    rows: '{first}–{last} of {count} rows',
    rowsCapped: '{first}–{last} of {count}+ rows',
    count: '{count, plural, one {# row} other {# rows}}',
    updated: 'Updated {time}',
    stale: "Couldn't refresh. Showing data from {time}.",
    totalsOmitted: 'Totals show when all rows fit on one page. Export includes them.',
  },
} as const satisfies TmStringTree;
