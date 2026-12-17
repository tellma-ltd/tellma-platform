// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, type AcmeLanguage, expect, test } from '../support/acme';
import { hubEvents } from '../support/attention';
import { landed } from '../support/details';
import { IMPORT_CODES, landWhileRunning, startBackgroundImport } from '../support/transfer';

// The Imports page against the real server (spec 0032 §11, §13): an import
// the editor starts in the background, in the sandbox, is followed on its
// page to the outcome its job recorded, by its requester on the job's event
// and by an administrator, whom no event reaches, on the page's 5 s poll.
// Each page lands while the job still runs, so the flow watches it follow:
// every read is answered so until the flow has seen the running state, and
// every read after that is the server's.

/**
 * The administrator who follows another's import: neither project's requester (the English
 * project's editor is its administrator), so the job's events never reach this account. Its
 * account reads Arabic in both projects.
 */
const ADMINISTRATOR = ACME_PRINCIPALS.adminAr;

/** An update import's counts of one customer, as each language words them. */
const UPDATED_ONE: Readonly<Record<AcmeLanguage, RegExp>> = {
  en: /^\s*0 added, 1 updated\s*$/,
  ar: /^\s*أُضيف (0|٠)، وحُدّث (1|١)\s*$/,
};

test.describe('the Imports page', () => {
  test("follows an import's job to its outcome, for its requester and for an administrator", async ({
    page,
    cast,
    lang,
    newContext,
  }, testInfo) => {
    // The requester's hub carries the flow's event beside the server's own.
    const hub = await hubEvents(page, 2);
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
    const code = IMPORT_CODES.background[lang];
    const job = await startBackgroundImport(page, lang, code, testInfo.outputPath(`${code}.xlsx`));
    const url = `/2/imports/${String(job.resourceId)}`;

    // --- The requester lands on it while it runs, and follows it on the job's event ---
    const release = await landWhileRunning(page.context(), job);
    await page.goto(url);
    await landed(page);
    const running = page.locator('[data-tm-import-running]');
    const bar = page.locator('tm-import-result-view').getByRole('progressbar');
    await expect(running).toBeVisible();
    await expect(bar).toHaveAttribute('aria-valuenow', '40');
    // From here every read is the server's, the event's re-read first.
    release();
    const reread = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/2/api/web/imports/get',
    );
    await hub.send('job.changed', { jobId: job.jobId });
    expect((await reread).ok(), 'the quiet re-read').toBe(true);
    // The server's answer, with no reload: the customer's own values, written back as an update. On
    // a busy host the job may still run at that read; its own event then moves the page on.
    await expect(page.locator('[data-tm-import-counts]')).toHaveText(UPDATED_ONE[lang], {
      timeout: 35_000,
    });
    await expect(running).toHaveCount(0);
    await expect(bar).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(url);

    // --- An administrator lands on it while it runs, and follows it on the 5 s poll ---
    // No event of another's job reaches the administrator; the page polls while it is in front.
    const admin = await (await newContext()).newPage();
    await signInAs(admin, ADMINISTRATOR);
    await warmUp(admin, '/1');
    const releaseAdmin = await landWhileRunning(admin.context(), job);
    await admin.goto(url);
    await landed(admin);
    await expect(admin.locator('[data-tm-import-running]')).toBeVisible();
    // From here every read is the server's, the next poll's first.
    releaseAdmin();
    await expect(admin.locator('[data-tm-import-counts]')).toHaveText(UPDATED_ONE.ar, {
      timeout: 35_000,
    });
    await expect(admin.locator('[data-tm-import-running]')).toHaveCount(0);
    expect(new URL(admin.url()).pathname).toBe(url);
  });
});
