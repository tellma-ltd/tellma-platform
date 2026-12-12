// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { salesCardSettled } from '../support/details';
import { gridRows, readsBeforeBarrier, recordEntityReads, settleSearch } from '../support/entity';

// A page the user returns to within the app restores without a request
// (spec 0025 §10, §15): Back from a customer's details to the customers'
// search page shows the rows it held, with no read of the server, and shows
// them in the first frame painted after the return. That frame is a timing
// gate parallel workers cannot hold, so its check runs in the nightly tier's
// performance gates.

/** The window members the return probe records in. */
interface ReturnWindow {
  /** The first frame after the return that showed the rows, counted from 1; unset before. */
  __acmeRowsFrame?: number;
}

/** The frames after the return the probe watches before it gives up. */
const WATCHED_FRAMES = 10;

/** The latest frame the rows may first show in: the first painted after the return. */
const RETURN_FRAME = 1;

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

  test('Back to a search page shows its rows in the first frame after the return @perf', async ({
    page,
  }) => {
    await searchThenDetails(page);

    // --- The probe counts frames from the return's history step ---
    await page.evaluate((watched) => {
      const probe = window as ReturnWindow;
      delete probe.__acmeRowsFrame;
      let frame = 0;
      const rows = (): boolean =>
        [...document.querySelectorAll('tm-search-host [role="row"]:has([role="gridcell"])')].some(
          (row) => row.checkVisibility(),
        );
      // Each frame's callback runs before it paints; a message it posts runs after the paint.
      const next = (): void => {
        requestAnimationFrame(() => {
          frame++;
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            if (rows()) {
              probe.__acmeRowsFrame = frame;
            } else if (frame < watched) {
              next();
            } else {
              probe.__acmeRowsFrame = Number.POSITIVE_INFINITY;
            }
          };
          channel.port2.postMessage(null);
        });
      };
      window.addEventListener('popstate', next, { once: true });
    }, WATCHED_FRAMES);

    await page.goBack();
    const frame = await page
      .waitForFunction(() => (window as ReturnWindow).__acmeRowsFrame)
      .then((handle) => handle.jsonValue() as Promise<number>);
    expect(frame, 'the frame after the return that first showed the rows').toBeLessThanOrEqual(
      RETURN_FRAME,
    );
  });
});
