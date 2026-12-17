// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { toasts } from '../support/attention';
import { TRANSFER_TEXT, startBackgroundExport } from '../support/transfer';

// The bell's jobs and notifications against the real server (spec 0028 §6,
// §8.4, §12). Each flow starts from an export or an import the editor runs
// in the background from the sandbox customers' search page, whose notices
// (`core.export.ready`, the job notices) are the rows the bell, its toasts
// and the Notifications page act on; the sandbox keeps them off the live
// tenant's flows. A sample export or import ends within moments of its
// start, so the flows that must act on a job while it still runs are
// pending, as are those that read one notice's read state, which need an
// inbox of their own.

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

/** A job a flow can still act on from the bell: one that runs longer than a sample export or import. */
const LONG_JOB =
  'a background export or import of the sample data that runs long enough for the bell to act on it before it ends';

/**
 * A principal of the flow's own: the editor's export notices read alike across the flows that
 * export in parallel, whose toasts may also mark them read, so a flow that reads one notice's read
 * state needs an inbox no other flow's exports reach.
 */
const OWN_INBOX = "a principal of the flow's own, whose inbox no other flow's export notices reach";

/** An Acme entity whose background import raises a confirmable warning in a later chunk. */
const CONFIRMABLE_IMPORT =
  'an Acme stack whose import raises a confirmable warning in a later chunk';

test.describe('the bell, its jobs and its notifications', () => {
  // --- Pending: an export started from a search page (spec 0019 §5, spec 0030 §13) ---
  test.beforeEach(async ({ page, cast }) => {
    // The editor reads the customers in both tenants; the sandbox holds the flows' jobs and notices.
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
  });

  // --- An export started from a search page (spec 0019 §5, spec 0030 §13) ---
  test.fixme(
    'an export shows live progress in the bell and stops from it',
    waitsFor(LONG_JOB),
    async () => {},
  );
  test('Track opens the export job page, which reaches Succeeded with no click and links the export', async ({
    page,
    lang,
  }) => {
    const words = TRANSFER_TEXT[lang];
    const job = await startBackgroundExport(page, lang);

    // --- The start's toast tracks the job on its page ---
    await toasts(page)
      .filter({ hasText: words.started })
      .getByRole('button', { name: words.track, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/2/jobs/${job.jobId}$`));
    // A busy host may still run the job as the page lands: the job's event moves the page on, and
    // its 30 s poll bounds the wait should the event be lost.
    await expect(page.locator('.tm-job-details__status tm-badge')).toHaveText(words.succeeded, {
      timeout: 35_000,
    });

    // --- The page links the export the job wrote, whose page downloads it ---
    const owner = page.locator('.tm-job-details__owner a');
    await expect(owner).toBeVisible();
    await owner.click();
    await expect(page).toHaveURL(/\/2\/exports\/\d+$/);
    await expect(page.locator('[data-tm-export-download]')).toBeVisible();
  });
  test('core.export.ready downloads the export from its toast', async ({ page, lang }) => {
    const words = TRANSFER_TEXT[lang];
    await startBackgroundExport(page, lang);

    // --- The ready notice toasts on the page that started it, and its action downloads the file ---
    // Another flow's export may toast on this page too: each ready toast downloads its own export.
    const ready = toasts(page).filter({ hasText: words.exportReady }).first();
    // A busy host may take a while to run the job; the notice toasts the moment it is raised.
    await expect(ready).toBeVisible({ timeout: 30_000 });
    const download = page.waitForEvent('download');
    await ready.getByRole('button', { name: words.download, exact: true }).click();
    expect(await (await download).failure()).toBeNull();
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  });
  // --- An import started from a search page (spec 0019 §6, spec 0030 §13) ---
  test.fixme(
    'an import stopped from the bell asks first, and its Import page shows the stopped outcome',
    waitsFor(LONG_JOB),
    async () => {},
  );
  test.fixme(
    'an import paused on a warning in its second chunk opens its Import page from the notice, where Confirm finishes it, and another one is stopped there',
    waitsFor(CONFIRMABLE_IMPORT),
    async () => {},
  );
  // --- Notices in the user's own inbox, which the user's own exports are the first to raise (spec 0019 §7) ---
  test.fixme('a bell row opened in a new tab is marked read', waitsFor(OWN_INBOX), async () => {});
  test.fixme(
    'Mark as read and Clear act on a selection of the Notifications page',
    waitsFor(OWN_INBOX),
    async () => {},
  );
});
