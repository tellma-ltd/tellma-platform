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
// paints its rows, with no frame of skeleton rows or of an empty grid. Before
// it, each frame paints the details page, while the router has yet to act on
// the history step, or the route host's skeleton (spec 0024 §4.4), never an
// empty content area; and the skeleton shows for two frames at most, the
// return's own and the one the page's module resolves in. Those frames are a
// timing gate parallel workers cannot hold, so their check runs in the
// nightly tier's performance gates.

/** What a frame after the return painted, in the content area. */
type ReturnPaint = 'details' | 'skeleton' | 'page' | 'rows' | 'empty';

/** The window members the return probe records in. */
interface ReturnWindow {
  /** What each frame after the return painted, in order; unset until the probe is done. */
  __acmeReturnPaints?: ReturnPaint[];
}

/** The frames after the return the probe watches before it gives up. */
const WATCHED_FRAMES = 10;

/**
 * The latest frame, counted from the route host's first, that may first
 * paint the search page: the skeleton's frame, the frame the page's module
 * resolves in, then the page.
 */
const PAGE_FRAME = 3;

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

    // --- The probe notes what each frame after the return's history step paints ---
    // A resize observer runs after every frame callback, just before the paint, so it reads the
    // frame as painted: a read after the paint could see the router's next change already.
    await page.evaluate((watched) => {
      const probe = window as ReturnWindow;
      delete probe.__acmeReturnPaints;
      const paints: ReturnPaint[] = [];
      const shows = (selector: string): boolean =>
        [...document.querySelectorAll(selector)].some((element) => element.checkVisibility());
      const read = (): ReturnPaint =>
        shows('tm-search-host [role="row"]:has([role="gridcell"])')
          ? 'rows'
          : shows('tm-search-host')
            ? 'page'
            : shows('tm-page-skeleton')
              ? 'skeleton'
              : shows('tm-details-host')
                ? 'details'
                : 'empty';
      // A pixel the frame callback resizes, so the observer runs in every frame.
      const marker = document.createElement('div');
      marker.style.cssText =
        'position: fixed; inset: 0 auto auto 0; block-size: 1px; pointer-events: none';
      document.body.append(marker);
      let painted: ReturnPaint | null = null;
      const observer = new ResizeObserver(() => (painted = read()));
      observer.observe(marker);
      const done = (): void => {
        observer.disconnect();
        marker.remove();
        probe.__acmeReturnPaints = paints;
      };
      const next = (): void => {
        requestAnimationFrame(() => {
          painted = null;
          marker.style.inlineSize = `${(paints.length % 2) + 1}px`;
          // A message posted here runs after the paint, once the observer has read it.
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            const paint = painted ?? read();
            paints.push(paint);
            if (paint === 'rows' || paints.length >= watched) {
              done();
            } else {
              next();
            }
          };
          channel.port2.postMessage(null);
        });
      };
      window.addEventListener('popstate', next, { once: true });
    }, WATCHED_FRAMES);

    await page.goBack();
    const paints = await page
      .waitForFunction(() => (window as ReturnWindow).__acmeReturnPaints)
      .then((handle) => handle.jsonValue() as Promise<ReturnPaint[]>);
    test.info().annotations.push({ type: 'return frames', description: paints.join(', ') });

    // --- The page's first frame paints its rows ---
    const first = paints.findIndex((paint) => paint === 'page' || paint === 'rows');
    expect(first, `the frames after the return: ${paints.join(', ')}`).toBeGreaterThanOrEqual(0);
    expect(paints[first], "the rows show in the page's first frame").toBe('rows');

    // --- Before it, the details page, then the route host's skeleton, never an empty area ---
    const before = paints.slice(0, first);
    const details = before.filter((paint) => paint === 'details').length;
    expect(before, 'the frames before the page').toEqual([
      ...Array<ReturnPaint>(details).fill('details'),
      ...Array<ReturnPaint>(first - details).fill('skeleton'),
    ]);
    expect(
      first - details + 1,
      "the page's first frame, from the route host's first",
    ).toBeLessThanOrEqual(PAGE_FRAME);
  });
});
