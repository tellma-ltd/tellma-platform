// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Request, type Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { gridRows } from '../support/entity';
import { SHELL_TEXT } from '../support/shell';
import {
  expectReviewed,
  fakeCapture,
  isScreenshotUpload,
  openCreditReview,
  openCustomers,
  openSupport,
  SUPPORT_TEXT,
  takeScreenshot,
} from '../support/support';

// Non-blocking (spec 0026 §14): telemetry is a keepalive call that nothing
// reads or awaits, so a relay that never answers changes nothing on screen;
// and a support request's send never holds the app: a navigation during
// the screenshot's upload goes through at once, closes the dialog and
// aborts the upload.

test.describe('telemetry and support never block', () => {
  // Each page's and dialog's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test('a relay that never answers changes nothing on screen', async ({ page, lang, cast }) => {
    // --- Every relay call is held open, unanswered, for the whole flow ---
    const held: Route[] = [];
    await page.context().route('**/api/client-telemetry', (route) => void held.push(route));
    await signInAs(page, cast.user);

    // --- A run, then a document change whose pagehide flushes, then the next page's own work ---
    const run = await openCreditReview(page, lang, 1);
    await run.click();
    await expectReviewed(page);
    await openCustomers(page);

    // --- A call of the open page is held: the one a page sends as it unloads may never reach the route ---
    const left = held.length;
    await expect
      .poll(async () => {
        if (held.length === left) {
          // A synthetic pagehide sends the page's queue with the page still open.
          await page.evaluate(() =>
            window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })),
          );
        }
        return held.length;
      })
      .toBeGreaterThan(left);

    // The page works as ever: no toast, no dialog, no busy region, and its next page loads.
    await expect(page.locator('.tm-toast')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    const again = await openCreditReview(page, lang, 1);
    await again.click();
    await expectReviewed(page);

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
  });

  test('a navigation during a send goes through at once, closes the dialog and aborts the upload', async ({
    page,
    lang,
    cast,
  }) => {
    await fakeCapture(page.context());
    await signInAs(page, cast.user);
    await openCustomers(page);
    // An in-app navigation to the tenant's home, so Back stays in the app.
    await page.locator('tm-app-bar a.tm-app-bar__wordmark').click();
    await expect(page).toHaveURL(/\/1$/);
    await expect(page.locator('main h1')).toBeVisible();

    // --- The screenshot's upload is held, so the send stays in flight ---
    const uploads: Route[] = [];
    await page.context().route(
      (url) => isScreenshotUpload(url.href),
      (route) => void uploads.push(route),
    );
    const failed = new Promise<Request>((resolve) =>
      page.on('requestfailed', (request) => {
        if (isScreenshotUpload(request.url())) {
          resolve(request);
        }
      }),
    );
    const dialog = await openSupport(page, lang);
    await takeScreenshot(dialog, lang);
    await dialog.getByRole('button', { name: SUPPORT_TEXT[lang].send, exact: true }).click();
    await expect(dialog.getByRole('progressbar')).toBeVisible();
    await expect.poll(() => uploads.length).toBe(1);

    // --- Back: the page changes at once, the dialog closes and the upload is aborted ---
    await page.goBack();
    await expect(page).toHaveURL(/\/1\/customers$/);
    await expect(gridRows(page).first()).toBeVisible();
    await expect(page.getByRole('dialog', { name: SHELL_TEXT[lang].reportProblem })).toHaveCount(0);
    await failed;

    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await Promise.all(uploads.map((route) => route.abort().catch(() => undefined)));
  });
});
