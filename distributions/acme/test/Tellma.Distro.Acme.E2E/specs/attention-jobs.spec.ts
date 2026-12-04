// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { test } from '../support/acme';

// The bell's jobs and notifications against the real server (spec 0028 §6,
// §8.4, §12). Each flow starts from an export or an import the user runs
// from a search page, whose notices (`core.export.ready`, the job notices)
// are the rows the bell, its toasts and the Notifications page act on.
// Acme's pages start neither yet: the export and import routes and the
// search page's Export and Import commands are spec 0019 §5-§7's and spec
// 0030 §13's, and until they ship no flow can put a notice in an e2e
// principal's inbox without moving another flow's badges. The flows are
// pending until then.

test.describe('the bell, its jobs and its notifications', () => {
  // --- Pending: an export started from a search page (spec 0019 §5, spec 0030 §13) ---
  test.fixme('an export shows live progress in the bell and stops from it', async () => {});
  test.fixme('Track opens the export job page, which reaches Succeeded with no click and links the export', async () => {});
  test.fixme('core.export.ready downloads the export from its toast', async () => {});
  // --- Pending: an import started from a search page (spec 0019 §6, spec 0030 §13) ---
  test.fixme('an import stopped from the bell asks first, and its Import page shows the stopped outcome', async () => {});
  // --- Pending: notices in the inbox, which the exports and imports raise (spec 0019 §7) ---
  test.fixme('a bell row opened in a new tab is marked read', async () => {});
  test.fixme('Mark as read and Clear act on a selection of the Notifications page', async () => {});
});
