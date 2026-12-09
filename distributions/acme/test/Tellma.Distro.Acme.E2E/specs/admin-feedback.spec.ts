// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ACME_TENANTS, expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';
import { shownFrame, watchFrame } from '../support/shell';

// The stock admin pages' instant feedback (spec 0032 §14): Edit, a tab
// switch and a popup editor each show in the first frame painted after the
// click or the key that asked for them, with nothing awaited from the
// server. On a role's page, Edit shows Save, the Members tab shows its
// body, whose skeleton holds the list's place while its chunk loads, and F2 on a Filter cell opens its popup, read-only in view mode;
// on the settings page, a click on the Invoicing tab shows Acme's body,
// whose chunk an earlier visit loaded. The grid's editing part loads with
// the first popup a page opens, so the popup's frame is read on its second.
// A frame probe per input records the frame, which is a timing gate
// parallel workers on one machine cannot hold, so the flow runs in the
// nightly tier's performance gates; the report records each frame. Nothing
// is saved: Edit is cancelled with no change.

/** The latest frame an edit, a tab or a popup may first show in: the first painted after the input. */
const FEEDBACK_FRAME = 1;

test.describe('admin feedback', () => {
  test('Edit, a tab and F2 on a Filter cell show in the frame after their input @perf', async ({
    page,
    cast,
  }) => {
    const frames: Record<string, number> = {};
    const client = await openTenant(page, cast.admin);
    const [role] = await firstRow(page, client, 'roles', 'Id', "Code = 'Sales'");
    await page.goto(`/1/roles/${String(role)}`);
    await landed(page);

    // --- F2 on a Filter cell, in view mode: its popup, read-only ---
    // The grid's editing part loads on the first popup a page opens, as the
    // Invoicing tab's chunk does on its first visit: one open and close first.
    const permissions = page.locator('tm-role-permissions');
    await permissions.locator('[role="row"]').nth(1).locator('[role="gridcell"]').nth(3).click();
    await page.keyboard.press('F2');
    await expect(page.locator('[data-tm-popup]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-tm-popup]')).toBeHidden();
    await watchFrame(page, 'keydown', '[data-tm-popup]', { key: 'F2' });
    await page.keyboard.press('F2');
    frames['filter popup'] = await shownFrame(page, "the Filter cell's popup");
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-tm-popup]')).toBeHidden();

    // --- The Members tab, from a click: its body, a skeleton until the members' chunk loads ---
    await watchFrame(page, 'click', 'tm-role-members-slot');
    await page.getByRole('tab').nth(1).click();
    frames['members tab'] = await shownFrame(page, 'the Members tab');
    await page.getByRole('tab').nth(0).click();

    // --- Edit, from a click: Save shows ---
    await watchFrame(page, 'click', DETAILS.save);
    await page.locator(DETAILS.edit).click();
    frames['edit'] = await shownFrame(page, 'Save, after Edit');
    await page.locator(DETAILS.cancel).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();

    // --- A settings tab, from a click, once an earlier visit loaded its chunk ---
    await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
    await expect(page.locator('.acme-invoicing-tab__preview')).toBeVisible();
    await page.getByRole('tab').nth(0).click();
    await expect(page.locator('.acme-invoicing-tab__preview')).toBeHidden();
    await watchFrame(page, 'click', '.acme-invoicing-tab__preview');
    await page.getByRole('tab').nth(1).click();
    frames['settings tab'] = await shownFrame(page, 'the Invoicing tab');

    test.info().annotations.push({ type: 'feedback frames', description: JSON.stringify(frames) });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });
});
