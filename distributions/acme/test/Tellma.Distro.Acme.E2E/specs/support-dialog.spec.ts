// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { fakeProblem, signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { openSessionMenu, SHELL_TEXT, shownFrame, watchFrame } from '../support/shell';
import { composeReady, openCreditReview, reportFromError } from '../support/support';

// Instant feedback (spec 0026 §12.1, §14): once the support host and the
// page snapshot have loaded at idle, Report a problem opens the support
// dialog in the click's own frame, with a placeholder in the dialog's final
// size, from the session menu and from a server error's dialog alike; the
// support entry point then loads into it.

/** The dialog the probe waits for: the modal holding the support host. */
const SUPPORT_HOST = '[role="dialog"] tm-support-host';

test.describe('the support dialog', () => {
  // The worker's install would hold the support host's lazy chunks that the click-frame probes
  // need loaded first. These flows are not about the worker.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
  });

  test("Report a problem in the session menu opens the dialog in the click's frame", async ({
    page,
    lang,
  }) => {
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: /.+/ })).toBeVisible();
    // The support host and the page snapshot load at idle after the first render.
    await page.waitForLoadState('networkidle');

    const menu = await openSessionMenu(page, lang);
    await watchFrame(page, 'click', SUPPORT_HOST);
    await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].reportProblem }).click();

    expect(await shownFrame(page, 'the support dialog')).toBeLessThanOrEqual(1);
    await composeReady(page, lang);
  });

  test("a server error's Report this problem opens the dialog in the click's frame", async ({
    page,
    lang,
  }) => {
    // The fake goes in before the page loads, which runs no report until Run review. Chromium can
    // miss a read from a page that the fresh service worker claimed just before the route was added.
    const stop = await fakeProblem(page, 'web/acme-reports/credit-exposure', {
      status: 500,
      code: 'server.internal',
    });
    const run = await openCreditReview(page, lang, 1);
    await page.waitForLoadState('networkidle');
    await run.click();
    const report = await reportFromError(page, lang);
    await stop();

    await watchFrame(page, 'click', SUPPORT_HOST);
    await report.click();

    expect(await shownFrame(page, 'the support dialog')).toBeLessThanOrEqual(1);
    await composeReady(page, lang);
  });
});
