// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { readsBeforeBarrier, recordEntityReads } from '../support/entity';
import {
  codeOf,
  gridRows,
  searchField,
  settleRead,
  tiles,
  VIEW_TOGGLE_MS,
  viewToggle,
} from '../support/search';
import { closeHeld, holdPreferenceWrites } from '../support/shell';

// Grid or tiles (spec 0030 §3.4, §8, §19): the select already holds the
// tiles' paths, so a toggle re-renders the rows the page holds and sends no
// request, and the highlight, the selection and the page carry over. The
// width picks the view: tiles below md, the grid from md; either toggles to
// the other. Below sm the toggle folds into the toolbar's More menu, where
// the views are a group of radio items in the toggle's order. The toggle
// writes the user's view preference, which the flows hold, so the user's
// stored view never changes.

/**
 * Toggles the view with a click on the toggle's segment, or below sm on its
 * item in the More menu.
 *
 * @param page - The page.
 * @param view - The view the click picks.
 * @param folded - Whether the toggle is folded into More, below sm.
 */
async function toggleTo(page: Page, view: 'grid' | 'tiles', folded = false): Promise<void> {
  const index = view === 'grid' ? 0 : 1;
  if (folded) {
    await page.locator('tm-search-host [data-tm-more]').click();
    await page.getByRole('menuitemradio').nth(index).click();
    return;
  }
  await viewToggle(page).getByRole('radio').nth(index).click();
}

test.describe('view toggle', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await holdPreferenceWrites(page);
  });

  // The page closes while its writes are still held, so none reaches the user's stored preferences.
  test.afterEach(async ({ page }) => {
    await closeHeld(page);
  });

  test('a toggle sends no request, and the highlight, the selection and the page carry over', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleRead(page, 'customers', () => page.goto('/1/customers?page=2&view=grid'));
    await expect(gridRows(page).first()).toBeVisible();
    await expect(viewToggle(page)).toBeVisible({ timeout: VIEW_TOGGLE_MS });

    // --- The second row highlighted from the field (a click on a row opens it); the third selected ---
    await searchField(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(gridRows(page).nth(1)).toHaveClass(/tm-grid__row--active/);
    const code = await codeOf(page, gridRows(page).nth(1));
    const selected = gridRows(page).nth(2);
    const selectedCode = await codeOf(page, selected);
    await selected.locator('[data-tm-checkcell] [role="checkbox"]').click();
    await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();

    // --- To tiles: the same page and the highlight on its tile, nothing read; the tiles show no
    // checks, so the selection is kept, with its bar, rather than shown on a tile ---
    const requests = recordEntityReads(page);
    await toggleTo(page, 'tiles');
    await expect(page).toHaveURL('/1/customers?page=2&view=tiles');
    await expect(page.locator('tm-search-host .tm-tiles__item--active')).toContainText(code);
    await expect(page.locator('tm-search-host .tm-tiles__item--selected')).toHaveCount(0);
    await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
    expect(await readsBeforeBarrier(page, requests), 'the toggle to tiles').toEqual([]);

    // --- Back to the grid: the same rows, highlight and selection, nothing read ---
    await toggleTo(page, 'grid');
    await expect(page).toHaveURL(/^[^?]*\/1\/customers\?page=2(&view=grid)?$/);
    await expect(gridRows(page).nth(1)).toHaveClass(/tm-grid__row--active/);
    await expect.poll(() => codeOf(page, gridRows(page).nth(1))).toBe(code);
    await expect.poll(() => codeOf(page, gridRows(page).nth(2))).toBe(selectedCode);
    await expect(
      gridRows(page).nth(2).locator('[data-tm-checkcell] [role="checkbox"]'),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
    expect(await readsBeforeBarrier(page, requests), 'the toggle back').toEqual([]);
  });

  for (const width of [390, 768] as const) {
    // The 768 width is quarantined: on the Linux runner a page chunk sometimes fails to load right
    // after the worker answers the navigation, and the search's read never comes.
    const quarantine = width === 768 ? ' @quarantine' : '';
    test(`the width's view shows first, and the other is a toggle away with no request (${width})${quarantine}`, async ({
      page,
    }) => {
      // Tiles below md, the grid from md.
      const [first, other] =
        width < 768 ? (['tiles', 'grid'] as const) : (['grid', 'tiles'] as const);
      const shown = (view: 'grid' | 'tiles'): ReturnType<typeof tiles> =>
        view === 'tiles' ? tiles(page) : gridRows(page);
      await page.setViewportSize({ width, height: 800 });
      await settleRead(page, 'customers', () => page.goto('/1/customers'));
      await expect(shown(first).first()).toBeVisible();
      await expect(shown(other)).toHaveCount(0);
      // Below sm the toggle is folded into More, which shows once the first rows land.
      const folded = width < 576;
      await expect(
        folded ? page.locator('tm-search-host [data-tm-more]') : viewToggle(page),
      ).toBeVisible({ timeout: VIEW_TOGGLE_MS });

      // --- The other view, from the toggle, over the rows the page holds ---
      const requests = recordEntityReads(page);
      await toggleTo(page, other, folded);
      await expect(page).toHaveURL(`/1/customers?view=${other}`);
      await expect(shown(other).first()).toBeVisible();
      await expect(shown(other).first()).toContainText('C-001');
      expect(await readsBeforeBarrier(page, requests), 'the toggle').toEqual([]);
    });
  }
});
