// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  SEARCH_TEXT,
  columnHeader,
  gridRows,
  highlighted,
  searchField,
  settleRead,
  settled,
  VIEW_TOGGLE_MS,
  viewToggle,
} from '../support/search';
import { closeHeld, holdPreferenceWrites, shownFrame, watchFrame } from '../support/shell';

// Instant feedback on the search page (spec 0030 §3.3, §6.1, §19): the first
// key after a pause shows the progress bar in its frame, and a sort, an
// applied filter, the next page and the view toggle each change the screen
// in their click's frame, the read that follows still on its way; Enter on
// the highlighted row shows the details chrome in its key's frame, the
// highlight having preloaded the route. Enter's probe is a flow of its own,
// expected to fail while the details chrome lands two frames late (a known
// gap: the chunks and the record's read the highlight is to preload are
// fetched only after the key), so its fix shows. A frame probe per gesture
// records the frame, which is a timing gate parallel workers on one machine cannot
// hold, so the flow runs in the nightly tier's performance gates; the report
// records each frame. The view toggle's preference writes are held, so the
// user's stored view never changes.

/** The latest frame a gesture's change may first show in: the first painted after the input. */
const FEEDBACK_FRAME = 1;

/** The progress bar over the results, once it shows. */
const PROGRESS = 'tm-search-host .tm-search-host__progress[role="progressbar"]';

test.describe('search feedback', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await holdPreferenceWrites(page);
  });

  // The page closes while its writes are still held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await closeHeld(page);
  });

  test('the first key, a sort, a filter, the next page and the view toggle show in the frame after their input @perf', async ({
    page,
    lang,
  }) => {
    const text = SEARCH_TEXT[lang];
    const frames: Record<string, number> = {};
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();
    await expect(viewToggle(page)).toBeVisible({ timeout: VIEW_TOGGLE_MS });

    // --- The first key after a pause: the progress bar, in the key's frame ---
    await searchField(page).focus();
    await watchFrame(page, 'keydown', PROGRESS, { key: 'C' });
    await page.keyboard.press('C');
    frames['first key'] = await shownFrame(page, 'the progress bar on the first key');
    await settled(page);

    // --- A sort: the header's state, in the click's frame ---
    await watchFrame(
      page,
      'click',
      'tm-search-host [role="columnheader"][data-key="Name"][aria-sort="ascending"]',
    );
    await columnHeader(page, 'Name').click();
    frames['sort'] = await shownFrame(page, "the Name header's sort");
    await settled(page);

    // --- A filter applied from the Filters popup: the counter and the bar, in Apply's frame ---
    await page.locator('tm-search-host [data-tm-filters]').click();
    await page
      .locator('[data-tm-filters-custom="credit"]')
      .getByRole('radio', { name: text.creditHigh })
      .check();
    await watchFrame(page, 'click', PROGRESS);
    await page.locator('[data-tm-filters-apply]').click();
    frames['filter'] = await shownFrame(page, 'the progress bar on Apply');
    await settled(page);

    // --- Back to every customer, then the next page: the bar, in the click's frame ---
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();
    await watchFrame(page, 'click', PROGRESS);
    await page.locator('tm-pager .tm-pager__next').click();
    frames['next page'] = await shownFrame(page, 'the progress bar on the next page');
    await settled(page);

    // --- The view toggle: the tiles or their skeleton, in the click's frame ---
    await watchFrame(
      page,
      'click',
      'tm-search-host tm-search-tiles, tm-search-host .tm-search-host__tiles-placeholder',
    );
    await viewToggle(page).getByRole('radio').nth(1).click();
    frames['view toggle'] = await shownFrame(page, 'the tiles');
    await expect(page.locator('tm-search-host tm-search-tiles')).toBeVisible();

    test.info().annotations.push({
      type: 'feedback frames',
      description: JSON.stringify(frames),
    });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });

  test('Enter on the highlighted row shows the details chrome in the frame after the key @perf', async ({
    page,
  }) => {
    // A known gap: the details chrome shows in the third frame after Enter, its route's chunks
    // and its read fetched only after the key, so the flow fails until the preload covers them.
    test.fail();
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();

    // --- Enter on the highlighted row: the details chrome, in the key's frame ---
    // The highlight from the field, which preloads the row's route; a click on a row would open it.
    await searchField(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(highlighted(page)).toHaveCount(1);
    // The preload runs at idle: two idle periods let it start and its cached chunks land.
    for (let idle = 0; idle < 2; idle++) {
      await page.evaluate(
        () => new Promise<void>((resolve) => requestIdleCallback(() => resolve())),
      );
    }
    await watchFrame(page, 'keydown', 'tm-details-host', { key: 'Enter' });
    await page.keyboard.press('Enter');
    const frame = await shownFrame(page, 'the details chrome');

    test
      .info()
      .annotations.push({ type: 'feedback frames', description: JSON.stringify({ enter: frame }) });
    expect(frame, 'enter').toBeLessThanOrEqual(FEEDBACK_FRAME);
  });
});
