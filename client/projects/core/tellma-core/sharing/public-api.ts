/**
 * Public API Surface of @tellma/core/sharing — the dialogs of a shareable
 * entity's actions: the share dialog, which stages who has access and how
 * and shows who can see the row and why, and the Change owner dialog. The
 * primary's `tmShareDialog()` and `tmTransferDialog()` load them with
 * import() when a dialog opens, so a page loads no sharing code until then.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

export { TmShareDialog } from './src/tm-share-dialog';
export { TmTransferDialog } from './src/tm-transfer-dialog';
