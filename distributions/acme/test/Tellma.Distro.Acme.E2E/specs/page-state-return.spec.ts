// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { salesCardSettled } from '../support/details';
import { gridRows, readsBeforeBarrier, recordEntityReads, settleSearch } from '../support/entity';

// A page the user returns to within the app restores without a request
// (spec 0025 §10, §15): Back from a customer's details to the customers'
// search page shows the rows it held, with no read of the server, and shows
// them in the page's first frame: the first frame that paints the search page
// paints its rows, with no frame of skeleton rows or of an empty grid. The
// route host's own skeleton may paint first, in the return's frame (spec 0024
// §4.4), while the host loads the page; the page then renders from what it
// remembered. That frame is a timing gate parallel workers cannot hold, so its
// check runs in the nightly tier's performance gates.

/** What the return probe found, frames counted from 1 after the return. */
interface ReturnFrames {
  /** The first frame that painted the search page. */
  readonly page: number;
  /** The first frame that painted its rows. */
  readonly rows: number;
}

/** The window members the return probe records in. */
interface ReturnWindow {
  /** The frames the probe found; unset before it has, and infinite for a frame it never saw. */
  __acmeReturnFrames?: ReturnFrames;
}

/** The frames after the return the probe watches before it gives up. */
const WATCHED_FRAMES = 10;

/**
 * Opens the customers' search page with its rows, then the first row's
 * details, through the app's own link, and waits for the details page's
 * sales card's run, when it shows, to land.
 *
 * @param page - The page, signed in.
 * @returns The first row's text, as the search page showed it.
 */
async function searchThenDetails(page: Page): Promise<string> {
  await settleSearch(page, 'customers', () => page.goto('/1/customers'));
  await expect(gridRows(page).first()).toBeVisible();
  const shown = (await gridRows(page).first().innerText()).trim();
  await gridRows(page).first().locator('a').first().click();
  await expect(page).toHaveURL(/\/1\/customers\/\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(gridRows(page)).toHaveCount(0);
  // The card's run is the details page's own, which may land after a barrier sent at once.
  await salesCardSettled(page);
  return shown;
}

test.describe('page state return', () => {
  // A frame probe's timing, which the worker's install on the first page would skew: the return
  // is not about the worker.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
  });

  test('Back to a search page shows the rows it held, with no read of the server', async ({
    page,
  }) => {
    const shown = await searchThenDetails(page);
    // The details page's own reads, up to a barrier, are not the return's.
    const reads = recordEntityReads(page);
    await readsBeforeBarrier(page, reads);
    reads.length = 0;

    await page.goBack();
    await expect(page).toHaveURL(/\/1\/customers$/);
    await expect(gridRows(page).first()).toHaveText(shown, { useInnerText: true });
    expect(await readsBeforeBarrier(page, reads), 'the reads the return made').toEqual([]);
  });

  test("Back to a search page shows its rows in the page's first frame @perf", async ({ page }) => {
    await searchThenDetails(page);

    // --- The probe counts frames from the return's history step ---
    // It notes the first frame that painted the search page and the first that painted its rows.
    await page.evaluate((watched) => {
      const probe = window as ReturnWindow;
      delete probe.__acmeReturnFrames;
      let frame = 0;
      let pageFrame = Number.POSITIVE_INFINITY;
      const shows = (selector: string): boolean =>
        [...document.querySelectorAll(selector)].some((element) => element.checkVisibility());
      // Each frame's callback runs before it paints; a message it posts runs after the paint.
      const next = (): void => {
        requestAnimationFrame(() => {
          frame++;
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            if (pageFrame === Number.POSITIVE_INFINITY && shows('tm-search-host')) {
              pageFrame = frame;
            }
            if (shows('tm-search-host [role="row"]:has([role="gridcell"])')) {
              probe.__acmeReturnFrames = { page: pageFrame, rows: frame };
            } else if (frame < watched) {
              next();
            } else {
              probe.__acmeReturnFrames = { page: pageFrame, rows: Number.POSITIVE_INFINITY };
            }
          };
          channel.port2.postMessage(null);
        });
      };
      window.addEventListener('popstate', next, { once: true });
    }, WATCHED_FRAMES);

    await page.goBack();
    const frames = await page
      .waitForFunction(() => (window as ReturnWindow).__acmeReturnFrames)
      .then((handle) => handle.jsonValue() as Promise<ReturnFrames>);
    // A frame the probe never saw serializes as null.
    expect(
      frames.rows ?? Number.POSITIVE_INFINITY,
      'the frame after the return that first showed the rows',
    ).toBeLessThanOrEqual(WATCHED_FRAMES);
    expect(frames.rows, "the rows show in the page's first frame").toBe(frames.page);
  });
});
