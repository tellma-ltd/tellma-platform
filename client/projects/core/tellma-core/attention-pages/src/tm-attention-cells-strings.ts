// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TmLocalization } from '@tellma/core';

// The English strings of the attention list cells (spec 0028 §10.2, §10.5),
// under `tm.attentionCells`: the unread mark of a notification's text and
// the job progress cell's words. They ship in this entry point, which the
// cells load from, and the cells register them when created; the job
// details page's own strings ship in its body's chunk.

/** The scope of the cells' strings under `tm`. */
const SCOPE = 'attentionCells';

/** The attention cells' English strings, under `tm.attentionCells`. */
export const TM_ATTENTION_CELLS_STRINGS_EN = {
  /** A notification's unread mark, for assistive technology. */
  unread: 'Unread',
  /** A job that has not started. */
  waiting: 'Waiting to start',
  /** The link to a job's owning record while it waits for confirmation. */
  review: 'Review',
} as const;

/**
 * Registers the attention cells' strings, once per app; a later call does nothing.
 *
 * @param l10n - The app's localization.
 */
export function tmRegisterAttentionCellsStrings(l10n: TmLocalization): void {
  l10n.ɵregisterStrings(SCOPE, TM_ATTENTION_CELLS_STRINGS_EN);
}
