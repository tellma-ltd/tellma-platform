// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page, type Route } from '@playwright/test';
import { fakeProblem, holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, holdSegmentedChunks, holdSelectChunks, test } from '../support/acme';
import { animationsFinished } from '../support/entity';
import { DETAILS } from '../support/details';
import { type AcmeShift, describeShifts, recordShifts, settledShifts } from '../support/layout';
import {
  fakeCapture,
  isScreenshotUpload,
  isSubmit,
  openCustomers,
  openSupport,
  SUPPORT_TEXT,
  takeScreenshot,
} from '../support/support';

// Stable layout (spec 0024 §14): the skeleton a cold entry holds has the
// page's final geometry, so the page replaces it with no layout shift, and
// so does the error state of a read that fails; and the support dialog
// keeps its geometry through its own work (spec 0026 §14).

/**
 * How long a cold load with the worker blocked may take to show the page's
 * heading: every script of the page then comes from the network through the
 * hold's route, which a busy machine slows past an assertion's usual wait.
 */
const COLD_LOAD_MS = 15_000;

/**
 * The shifts of a cold entry that are layout regressions. A cold identity
 * may resize the content-sized session button and move the bell and tray
 * horizontally; every other source, and any vertical movement, is one.
 *
 * @param shifts - The shifts the page reported.
 * @returns The regressions among them.
 */
function unexpectedShifts(shifts: readonly AcmeShift[]): AcmeShift[] {
  return shifts.filter((shift) => {
    if (shift.sources.length === 0) return true;
    return shift.sources.some((source) => {
      if (!source.inSessionCluster) return true;
      const before = source.previousRect.split(/[ ,x]/).map(Number);
      const after = source.currentRect.split(/[ ,x]/).map(Number);
      return before[1] !== after[1] || before[3] !== after[3];
    });
  });
}

test.describe('layout shift', () => {
  test('a cold entry keeps its page stable while the session fits its synced identity', async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The shell and its fonts are on the device; the tenant's launch documents are not.
    await warmUp(page, '/tenants');
    // Every layout shift of the next document, from its first frame on.
    await recordShifts(page);
    const hold = await holdNetwork(page);

    await page.goto('/1/customers');
    await expect(page.locator('tm-page-skeleton')).toBeVisible();
    await hold.release();
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();

    const unexpected = unexpectedShifts(await settledShifts(page));
    expect(
      unexpected.map((shift) => shift.value),
      describeShifts(unexpected),
    ).toEqual([]);
  });

  // The wordmark's file loads in its own time, after the bar's first frame on
  // a device that has never loaded it: its image keeps the box its file's
  // ratio gives it, so nothing after it in the bar moves when the file lands.
  // The image, and the item after it in its bar.
  for (const [url, wordmark, next] of [
    ['/1/customers', '.tm-app-bar__wordmark img', '.tm-app-bar__group'],
    ['/tenants', '.tm-tenantless-shell__wordmark img', '.tm-tenantless-shell__spacer'],
  ] as const) {
    test(`the wordmark keeps its box while its file loads (${url})`, async ({
      page,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      // The brand files, held: a first visit, so no service worker answers them.
      const held: Route[] = [];
      let holding = true;
      await page.route('**/brand/*.svg', (route) =>
        holding ? void held.push(route) : route.fallback(),
      );

      await page.goto(url);
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: url === '/tenants' ? text.chooseTenant : text.customers,
        }),
      ).toBeVisible();
      const image = page.locator(wordmark);
      const after = page.locator(next);
      expect(await image.evaluate((element: HTMLImageElement) => element.complete)).toBe(false);
      const before = [await image.boundingBox(), await after.boundingBox()];
      expect(before[0]?.width).toBeGreaterThan(0);

      holding = false;
      await Promise.all(held.map((route) => route.fallback()));
      await expect
        .poll(() =>
          image.evaluate(
            (element: HTMLImageElement) => element.complete && element.naturalWidth > 0,
          ),
        )
        .toBe(true);
      expect([await image.boundingBox(), await after.boundingBox()]).toEqual(before);
    });
  }

  test.describe('with the worker blocked', () => {
    // The worker claims the page once it activates and answers the lazy files
    // from its own cache, past the page's routes: the hold needs it blocked.
    test.use({ serviceWorkers: 'block' });
    // The hold's route may still be fetching a file when the flow ends; its
    // callback must not outlive the test, or the error it then throws fails
    // the worker and the next test with it.
    test.afterEach(async ({ page }) => {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });

    // The pager's page-size select loads on demand; until it lands, a stand-in
    // of its geometry holds its place, so the swap moves nothing.
    test("the pager's size select replaces its stand-in with zero shift", async ({
      page,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await recordShifts(page);
      const select = await holdSelectChunks(page);

      await page.goto('/1/customers');
      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible({
        timeout: COLD_LOAD_MS,
      });
      const standIn = page.locator('tm-pager .tm-pager__proxy');
      const next = page.locator('tm-pager .tm-pager__next');
      // The page settles first: its rows, the pager's status and the fonts.
      await expect(
        page.getByRole('grid').locator('[role="rowgroup"] [role="row"]').first(),
      ).toBeVisible();
      await expect(page.locator('tm-pager .tm-pager__fraction')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expect(standIn).toBeVisible();
      await expect(page.locator('tm-pager tm-select')).toHaveCount(0);
      const before = [await standIn.boundingBox(), await next.boundingBox()];
      const earlier = (await settledShifts(page)).length;

      await select.release();
      await expect(standIn).toHaveCount(0);
      expect([
        await page.locator('tm-pager tm-select').boundingBox(),
        await next.boundingBox(),
      ]).toEqual(before);
      // Only the swap is judged: the shifts reported after the release.
      const shifts = (await settledShifts(page)).slice(earlier);
      expect(
        shifts.map((shift) => shift.value),
        describeShifts(shifts),
      ).toEqual([]);
    });

    // The search page's view toggle loads once the first rows land; until it
    // does, a stand-in of its geometry holds its place at the toolbar's end,
    // so the swap moves nothing: with its labels hidden, and from xl with them.
    for (const [name, width] of [
      ['icons only', 1100],
      ['labelled', 1600],
    ] as const) {
      test(`the view toggle replaces its stand-in with zero shift (${name})`, async ({
        page,
        text,
        cast,
      }) => {
        await page.setViewportSize({ width, height: 800 });
        await signInAs(page, cast.user);
        await recordShifts(page);
        const segmented = await holdSegmentedChunks(page);

        await page.goto('/1/customers');
        await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible({
          timeout: COLD_LOAD_MS,
        });
        const standIn = page.locator('.tm-search-view-standin');
        const refresh = page.locator('tm-page-header [data-tm-refresh]');
        // The page settles first: its rows, the pager's status and the fonts.
        await expect(
          page.getByRole('grid').locator('[role="rowgroup"] [role="row"]').first(),
        ).toBeVisible();
        await expect(page.locator('tm-pager .tm-pager__fraction')).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        await expect(standIn).toBeVisible();
        await expect(page.locator('tm-segmented[data-tm-view]')).toHaveCount(0);
        const before = [await standIn.boundingBox(), await refresh.boundingBox()];
        const earlier = (await settledShifts(page)).length;

        await segmented.release();
        // The stand-in stays beside the toggle, hidden once the toggle is whole.
        await expect(standIn).toBeHidden();
        const toggle = page.locator('tm-segmented[data-tm-view]');
        await expect(toggle).toBeVisible();
        // From xl the toggle shows its labels, as its stand-in did.
        await expect(toggle.locator('.tm-segmented__label').first()).toBeVisible({
          visible: width >= 1600,
        });
        expect([await toggle.boundingBox(), await refresh.boundingBox()]).toEqual(before);
        // Only the swap is judged: the shifts reported after the release.
        const shifts = (await settledShifts(page)).slice(earlier);
        expect(
          shifts.map((shift) => shift.value),
          describeShifts(shifts),
        ).toEqual([]);
      });
    }
  });

  // Spec 0026 §14: the capture hides the support dialog with `visibility`, so nothing reflows
  // while it runs; the screenshot slot is a fixed 16:9 box, so the preview fills it without moving
  // anything; and the upload's progress lies across the slot's foot. The boxes are compared as
  // well as the shifts, since a shift within half a second of a click is not reported.
  test('the support dialog moves nothing across the capture, the preview and the send', async ({
    page,
    lang,
    cast,
  }) => {
    // Tall enough for the whole dialog: in a shorter one its body scrolls the slot into view as
    // the focus moves, which moves the boxes on screen without any change of layout.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await fakeCapture(page.context());
    await signInAs(page, cast.user);
    await recordShifts(page);
    await openCustomers(page);
    const dialog = await openSupport(page, lang);
    // The dialog rests: its fonts loaded and its entrance (a fade and a slight scale) finished.
    await page.evaluate(() => document.fonts.ready);
    await animationsFinished(page);
    const slot = dialog.locator('.tm-support-dialog__slot');
    const footer = dialog.locator('[tmModalFooter]');
    const boxes = async (): Promise<unknown[]> => [
      await dialog.boundingBox(),
      await slot.boundingBox(),
      await footer.boundingBox(),
    ];
    const before = await boxes();
    const earlier = (await settledShifts(page)).length;

    // --- The capture and its preview ---
    await takeScreenshot(dialog, lang);
    expect(await boxes()).toEqual(before);

    // --- The send, its upload held so its progress shows ---
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => isScreenshotUpload(url.href),
      async (route) => {
        await released;
        await route.fallback();
      },
    );
    const answered = page.waitForResponse((response) => isSubmit(response.url()));
    await dialog.getByRole('button', { name: SUPPORT_TEXT[lang].send, exact: true }).click();
    await expect(dialog.getByRole('progressbar')).toBeVisible();
    expect(await boxes()).toEqual(before);

    // Only the dialog's own work is judged: the shifts reported after it opened, up to the send's
    // progress. The receipt that follows is the Sent state, which replaces the form.
    const shifts = (await settledShifts(page)).slice(earlier);
    expect(
      shifts.map((shift) => shift.value),
      describeShifts(shifts),
    ).toEqual([]);
    release();
    await answered;
    await expect(
      dialog.getByRole('button', { name: SUPPORT_TEXT[lang].close, exact: true }).last(),
    ).toBeFocused();
  });

  test('an error state replaces the skeleton with zero shift', async ({ page, cast }) => {
    await signInAs(page, cast.user);
    // The shell and its fonts are on the device; the tenant's launch documents are not.
    await warmUp(page, '/tenants');
    // A record's read that fails: the server's error, which the page does not retry.
    await fakeProblem(page, 'web/customers/get', { status: 500, code: 'internal-error' });
    // Every layout shift of the next document, from its first frame on.
    await recordShifts(page);
    const hold = await holdNetwork(page);

    await page.goto('/1/customers/1');
    await expect(page.locator('tm-page-skeleton')).toBeVisible();
    await hold.release();
    await expect(page.locator(`${DETAILS.band} tm-error-state`)).toBeVisible({
      timeout: COLD_LOAD_MS,
    });

    const unexpected = unexpectedShifts(await settledShifts(page));
    expect(
      unexpected.map((shift) => shift.value),
      describeShifts(unexpected),
    ).toEqual([]);
  });
});
