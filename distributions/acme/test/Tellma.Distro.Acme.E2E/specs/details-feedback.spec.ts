// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { DETAILS, landed } from '../support/details';
import { gridRows, settleRead } from '../support/search';
import { shownFrame, watchFrame } from '../support/shell';

// Instant feedback on the details page (spec 0031 §3.3, §3.4, §5.2, §18):
// Edit, Cancel, a pager step, Refresh and New each change the screen in
// their click's frame, whatever the read that follows still has to do. Edit
// swaps the toolbar for Save; Cancel with nothing changed swaps it back; a
// step and Refresh show the progress bar over the held record. New shows the
// create page's route skeleton once the router has reached it, as any route
// does (spec 0024 §4.4), which it usually has by the click's frame; until it
// has, the bar runs over the record. A frame probe per gesture records the
// frame, a timing gate parallel workers on one machine cannot hold, so the
// flow runs in the nightly tier's performance gates; the report records each
// frame.

/** The frame each gesture's change must show in: the first painted after its input. */
const FEEDBACK_FRAME = 1;

test.describe('details feedback', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
  });

  test('Edit, Cancel, a pager step, Refresh and New show in the frame after their click @perf', async ({
    page,
  }) => {
    const frames: Record<string, number> = {};
    // From lg, New stays on the toolbar rather than in the Actions menu.
    await page.setViewportSize({ width: 1440, height: 900 });

    // --- A customer opened from the search page, so the pager steps through its results ---
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    await gridRows(page).nth(1).click();
    await expect(page.locator(DETAILS.next)).toBeVisible();
    await landed(page);

    // --- Edit: Save, in the click's frame ---
    await watchFrame(page, 'click', DETAILS.save);
    await page.locator(DETAILS.edit).click();
    frames['edit'] = await shownFrame(page, "Edit's Save");

    // --- Cancel with nothing changed: Edit, in the click's frame ---
    await watchFrame(page, 'click', DETAILS.edit);
    await page.locator(DETAILS.cancel).click();
    frames['cancel'] = await shownFrame(page, "Cancel's Edit");

    // --- The next record: the bar over the held record, in the click's frame ---
    await watchFrame(page, 'click', DETAILS.bar);
    await page.locator(DETAILS.next).click();
    frames['next'] = await shownFrame(page, "the next record's bar");
    await landed(page);

    // --- Refresh: the bar, in the click's frame ---
    await watchFrame(page, 'click', DETAILS.bar);
    await page.locator(DETAILS.refresh).click();
    frames['refresh'] = await shownFrame(page, "Refresh's bar");
    await landed(page);

    // --- New: the bar over the record, or the create page's skeleton or Save, in the click's frame ---
    await watchFrame(page, 'click', `${DETAILS.bar}, main tm-page-skeleton, ${DETAILS.save}`);
    await page.locator('.tm-details__create').click();
    frames['new'] = await shownFrame(page, "New's bar, skeleton or Save");
    await expect(page).toHaveURL(/\/1\/customers\/new/);

    test.info().annotations.push({ type: 'feedback frames', description: JSON.stringify(frames) });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });
});
