// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmLocalization } from '@tellma/core';

// The English strings of the job details page (spec 0028 §10.5), under
// `tm.attentionJob`: the progress block's start time, the owning record's
// link, the confirmation block, and the polite announcements of a status
// change. They ship in the page body's chunk, which registers them; the
// field labels and the status names are Core's shared resources, and
// "Waiting to start" is the cells' (`tm.attentionCells`).

/** The scope of the job details page's strings under `tm`. */
const SCOPE = 'attentionJob';

/** The job details page's English strings, under `tm.attentionJob`. */
export const TM_JOB_DETAILS_STRINGS_EN = {
  /** When the job started, its time a relative time in its own isolate. */
  started: 'Started {time}',
  /** The link to the record that owns the job, such as "Open Export". */
  open: 'Open {entity}',
  /** The confirmation block's lead, over the warnings the job raised. */
  warnings: 'The job stopped to ask before it goes on despite these warnings:',
  /** The warnings past those listed. */
  more: 'and {count, number} more',
  /** The announcement of a job that succeeded. */
  finished: 'Job finished.',
  /** The announcement of a job that failed, with its error's message. */
  failed: 'Job failed: {message}',
  /** The announcement of a job that was stopped. */
  stopped: 'Job stopped.',
  /** The announcement of a job that waits for its initiator's confirmation. */
  awaiting: 'Job waiting for confirmation.',
} as const;

/**
 * Registers the job details page's strings, once per app; a later call does nothing.
 *
 * @param l10n - The app's localization.
 */
export function tmRegisterJobDetailsStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings(SCOPE, TM_JOB_DETAILS_STRINGS_EN);
}
