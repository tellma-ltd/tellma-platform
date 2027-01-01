// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page, type Request } from '@playwright/test';
import { fakeProblem, goOffline, signInAs, tmFetchRoute, warmUp } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { BIDI_CONTROLS, gridRows } from '../support/entity';
import {
  composeReady,
  expectReviewed,
  fakeCapture,
  isTelemetry,
  openCreditReview,
  openCustomers,
  openDiagnostics,
  openSupport,
  reportFromError,
  sendRequest,
  SUPPORT_SENDER,
  SUPPORT_TENANT,
  SUPPORT_TEXT,
  takeScreenshot,
  uniqueMessage,
} from '../support/support';

// The support flows on Acme (spec 0026 §13, Playwright on Acme): the
// diagnostics shortcut's copy, read back from Chromium's clipboard; a server
// error's Report this problem, through a fake capture and Send, to the
// Support requests pages, which show the request and its screenshot, and to
// an administrator's bell; the telemetry relay reached by the pagehide
// flush, held offline and flushed once back online, and never called while
// the distribution turns telemetry off; and the support dialog and the
// Diagnostics panel at the four widths, mirrored in Arabic. Each project
// runs them in its own language and direction. Pull requests run the phone
// and the desktop widths, whose footers stack and sit in a row; the tablet
// and `lg` widths run nightly.

/** The widths the dialog and the panel are checked at: a phone, a tablet, the `lg` breakpoint and a desktop, each with whether it runs on pull requests. */
const WIDTHS = [
  { width: 390, pr: true },
  { width: 768, pr: false },
  { width: 992, pr: false },
  { width: 1440, pr: true },
] as const;

/** The copy shortcut's chord, as Playwright presses it. */
const COPY_KEYS = 'ControlOrMeta+Alt+Shift+D';

/** Run review's shortcut, as Playwright presses it. */
const RUN_KEYS = 'ControlOrMeta+Shift+A';

/** The event a credit review's run records. */
const RUN_EVENT = 'acme.credit-exposure.run';

/** How long a flow waits for a send a hold no longer stops. */
const FLUSH_MS = 15_000;

/** A whole flush window and a little more, run on the page's fake clock: the queue's timer fires 30 s after its first item. */
const FLUSH_WINDOW_MS = 32_000;

/**
 * Records the telemetry relay's calls of a page's context from now on.
 *
 * @param page - The page.
 * @returns The calls so far, as a live list.
 */
function recordTelemetry(page: Page): Request[] {
  const calls: Request[] = [];
  page.context().on('request', (request) => {
    if (isTelemetry(request)) {
      calls.push(request);
    }
  });
  return calls;
}

/**
 * Runs the credit review from its shortcut and waits for its count.
 *
 * @param page - The page, on the credit-review page.
 */
async function runReview(page: Page): Promise<void> {
  await page.locator('main h1').focus();
  await page.keyboard.press(RUN_KEYS);
  await expectReviewed(page);
}

test.describe('support', () => {
  test.describe('with the worker blocked', () => {
    // The dialogs' and panels' chunks load on their first use, which the worker's install would hold.
    blockServiceWorker();

    test('the diagnostics shortcut copies the diagnostics in plain English with no bidi control', async ({
      page,
      cast,
    }) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await signInAs(page, cast.user);
      await openCustomers(page);

      await page.keyboard.press(COPY_KEYS);

      await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('\n');
      const text = await page.evaluate(() => navigator.clipboard.readText());
      // The versions, the session, the page and the requests, in English with Latin digits.
      // The clipboard holds the platform's line ends: CRLF on Windows.
      const lines = text.split(/\r?\n/);
      expect(lines[0]).toMatch(
        /^.+ diagnostics · \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} [+-]\d{2}:\d{2}$/,
      );
      expect(lines[1]).toMatch(/^UI \S+ · server \S+ · platform \S+$/);
      expect(text).toMatch(/^Tenant 1 · tab /m);
      expect(text).toMatch(/^Page \/:t\/customers \(search\) · status ready/m);
      expect(text).toMatch(/ POST customers\/query /);
      expect(text).not.toMatch(BIDI_CONTROLS);
    });

    test("a server error's Report this problem sends a request with its screenshot, which the Support requests pages show and an administrator's bell announces", async ({
      page,
      lang,
      cast,
      newContext,
    }) => {
      const text = SUPPORT_TEXT[lang];
      await fakeCapture(page.context());
      await signInAs(page, cast[SUPPORT_SENDER[lang]]);

      // --- Run review fails with a server error, whose dialog offers Report this problem ---
      // The fake goes in before the page loads, which runs no report until Run review.
      const stop = await fakeProblem(page, 'web/acme-reports/credit-exposure', {
        status: 500,
        code: 'server.internal',
        title: 'Internal error.',
      });
      const run = await openCreditReview(page, lang, SUPPORT_TENANT);
      await run.click();
      const report = await reportFromError(page, lang);
      await report.click();
      const dialog = await composeReady(page, lang);
      await stop();

      // --- A message, the fake screenshot, then Send ---
      const message = uniqueMessage('Run review failed');
      await dialog.getByRole('textbox', { name: text.message }).fill(message);
      await takeScreenshot(dialog, lang);
      const receipt = await sendRequest(page, dialog, lang);
      expect(receipt.administratorsNotified).toBe(true);
      await dialog.getByRole('button', { name: text.close, exact: true }).last().click();
      await expect(dialog).toHaveCount(0);

      // --- The Support requests page lists it, with its screenshot's file ---
      await page.goto(`/${SUPPORT_TENANT}/support-requests`);
      const row = gridRows(page).filter({ hasText: message });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText('screenshot.png');

      // --- Its details page shows the message and the screenshot's thumbnail ---
      await page.goto(`/${SUPPORT_TENANT}/support-requests/${receipt.id}`);
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      const summary = page.locator('tm-support-dump-summary');
      await expect(summary).toBeVisible();
      // The thumbnail is fetched once its box nears the viewport.
      await summary.locator('tm-image').scrollIntoViewIfNeeded();
      const thumbnail = summary.locator('tm-image img');
      await expect(thumbnail).toBeVisible();
      await expect
        .poll(() =>
          thumbnail.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true);

      // --- The tenant's administrator's bell announces it ---
      const adminContext = await newContext();
      const admin = await adminContext.newPage();
      await signInAs(admin, cast.admin);
      await admin.goto(`/${SUPPORT_TENANT}`);
      const bell = admin.locator('tm-app-bar [data-tm-slot="bell"] > button');
      await bell.click();
      const panel = admin.locator('#tm-attention-bell-panel');
      await expect(panel).toBeVisible();
      // The notification's own sentence ends "(request N)", N this request's number in either digit
      // set, so no other row's number, time or date can stand in for it.
      const id = String(receipt.id);
      const indic = id.replace(/\d/gu, (digit) => String.fromCharCode(0x0660 + Number(digit)));
      await expect(panel).toContainText(
        new RegExp(
          `\\(${text.request}\\s[\u2066-\u2069]?(?:${id}|${indic})[\u2066-\u2069]?\\)`,
          'u',
        ),
      );
    });

    // With no worker in the page's way, each of the relay's calls is the page's own, read with its
    // body and its answer.
    test('the pagehide flush takes what the page recorded to the relay', async ({
      page,
      lang,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await openCreditReview(page, lang, 1);
      await runReview(page);

      // A pagehide sends what the page holds, its run among it, in a keepalive call the relay
      // accepts. The event is dispatched with the page kept, so its call's answer is still read.
      const sent = page.waitForRequest(
        (request) => isTelemetry(request) && (request.postData() ?? '').includes(`"${RUN_EVENT}"`),
      );
      await page.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })),
      );
      const call = await sent;
      expect((await call.response())?.status()).toBe(204);
    });
  });

  test('offline, the queue holds through a flush window; back online, it flushes', async ({
    page,
    lang,
    cast,
  }) => {
    // The page's timers run on a fake clock, which passes on its own until the test runs it ahead.
    await page.clock.install();
    await signInAs(page, cast.user);
    await warmUp(page, '/1/credit-review');
    await openCreditReview(page, lang, 1);

    // --- A run, its count read online; then offline, a whole flush window sends nothing ---
    await runReview(page);
    const online = await goOffline(page);
    const calls = recordTelemetry(page);
    await page.clock.runFor(FLUSH_WINDOW_MS);
    expect(calls).toEqual([]);

    // --- Back online, the hold lifts and the queue flushes, the run in it ---
    await online();
    await expect
      .poll(() => calls.some((call) => (call.postData() ?? '').includes(`"${RUN_EVENT}"`)), {
        timeout: FLUSH_MS,
      })
      .toBe(true);
  });

  test.describe('with telemetry off', () => {
    // The distribution document is read from the network on each launch, past the worker.
    test.use({ serviceWorkers: 'block' });

    test('nothing reaches the relay, through a run and a pagehide', async ({
      page,
      lang,
      cast,
    }) => {
      await page.context().route('**/api/distribution-info', async (route) => {
        const response = await tmFetchRoute(route);
        const json = (await response.json()) as { telemetry: Record<string, unknown> };
        await route.fulfill({
          response,
          json: { ...json, telemetry: { ...json.telemetry, enabled: false } },
        });
      });
      await signInAs(page, cast.user);
      const calls = recordTelemetry(page);

      await openCreditReview(page, lang, 1);
      await runReview(page);
      await openCustomers(page);
      await page.goto('about:blank');
      // A pagehide's send would have left by now.
      await page.waitForTimeout(2_000);

      expect(calls.map((call) => call.url())).toEqual([]);
    });
  });

  test.describe('at each width', () => {
    // The menu's, the dialog's and the panel's chunks load here, which the worker's install would hold.
    blockServiceWorker();

    for (const { width, pr } of WIDTHS) {
      test(`the support dialog and the Diagnostics panel fit and mirror at ${width} px${pr ? '' : ' @nightly'}`, async ({
        page,
        lang,
        cast,
      }) => {
        await page.setViewportSize({ width, height: 900 });
        await signInAs(page, cast.user);
        await openCustomers(page);
        const ltr = lang === 'en';
        await expect(page.locator('html')).toHaveAttribute('dir', ltr ? 'ltr' : 'rtl');

        // --- The dialog stays within the viewport, its footer in reading order ---
        const dialog = await openSupport(page, lang);
        await expectWithinViewport(page, dialog);
        const text = SUPPORT_TEXT[lang];
        const send = dialog.getByRole('button', { name: text.send, exact: true });
        const cancel = dialog.getByRole('button', { name: text.cancel, exact: true });
        await send.scrollIntoViewIfNeeded();
        await expect(send).toBeVisible();
        const [sendBox, cancelBox] = [(await send.boundingBox())!, (await cancel.boundingBox())!];
        // Send ends the footer: after Cancel in the reading direction, or below it when they stack.
        if (Math.abs(sendBox.y - cancelBox.y) < 1) {
          expect(sendBox.x > cancelBox.x).toBe(ltr);
        } else {
          expect(sendBox.y).toBeGreaterThan(cancelBox.y);
        }
        await cancel.click();
        await expect(dialog).toHaveCount(0);

        // --- The Diagnostics panel stays within the viewport too ---
        const about = await openDiagnostics(page, lang);
        const panel = about.locator('tm-diagnostics');
        await expect(panel.getByRole('button', { name: text.copy })).toBeVisible();
        await expectWithinViewport(page, about);
        await page.keyboard.press('Escape');
        await expect(about).toHaveCount(0);
      });
    }
  });
});

/**
 * Checks that an overlay lies within the viewport's width and that the
 * page does not scroll sideways.
 *
 * @param page - The page.
 * @param overlay - The overlay.
 */
async function expectWithinViewport(page: Page, overlay: Locator): Promise<void> {
  const box = (await overlay.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width + 0.5);
  const scrolls = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(scrolls, 'the page scrolls sideways').toBe(false);
}
