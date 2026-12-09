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

/**
 * The reason a pending flow gives: the surface whose arrival turns it on.
 *
 * @param owner - The surface, as the product names it.
 * @returns The flow's details, with its reason.
 */
function waitsFor(owner: string): {
  readonly annotation: { readonly type: string; readonly description: string };
} {
  return { annotation: { type: 'fixme', description: `Waits for ${owner}.` } };
}

/** The search page's background Export, which starts an export job and raises its notice. */
const BACKGROUND_EXPORT =
  "the search page's background Export: its job, its progress and its ready notice";

/**
 * The Exports and Imports pages' own flows, which follow a job to its outcome: the pages are in
 * place, and these flows are written with them once the host serves background exports and imports.
 */
const JOB_PAGES =
  "the Exports and Imports pages' flows, written once the host serves background exports and imports";

/** An Acme entity whose background import raises a confirmable warning in a later chunk. */
const CONFIRMABLE_IMPORT =
  'an Acme stack whose import raises a confirmable warning in a later chunk';

test.describe('the bell, its jobs and its notifications', () => {
  // --- Pending: an export started from a search page (spec 0019 §5, spec 0030 §13) ---
  test.fixme(
    'an export shows live progress in the bell and stops from it',
    waitsFor(BACKGROUND_EXPORT),
    async () => {},
  );
  test.fixme(
    'Track opens the export job page, which reaches Succeeded with no click and links the export',
    waitsFor(JOB_PAGES),
    async () => {},
  );
  test.fixme(
    'core.export.ready downloads the export from its toast',
    waitsFor(BACKGROUND_EXPORT),
    async () => {},
  );
  // --- Pending: an import started from a search page (spec 0019 §6, spec 0030 §13) ---
  test.fixme(
    'an import stopped from the bell asks first, and its Import page shows the stopped outcome',
    waitsFor(JOB_PAGES),
    async () => {},
  );
  test.fixme(
    'an import paused on a warning in its second chunk opens its Import page from the notice, where Confirm finishes it, and another one is stopped there',
    waitsFor(CONFIRMABLE_IMPORT),
    async () => {},
  );
  // --- Pending: notices in the user's own inbox, which the user's own exports are the first to raise (spec 0019 §7) ---
  test.fixme(
    'a bell row opened in a new tab is marked read',
    waitsFor(BACKGROUND_EXPORT),
    async () => {},
  );
  test.fixme(
    'Mark as read and Clear act on a selection of the Notifications page',
    waitsFor(BACKGROUND_EXPORT),
    async () => {},
  );
});
