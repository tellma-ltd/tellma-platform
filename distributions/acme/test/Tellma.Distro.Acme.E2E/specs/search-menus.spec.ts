// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { cellOf, gridRows, settleRead } from '../support/search';

// The menus on the search grid's cells (spec 0030 §7, §18): a right-click on
// a cell's link, the first column's, is the browser's own, so its native
// menu offers to open the row in a new tab or copy its address; a
// right-click elsewhere in a row opens the grid's own menu.

/**
 * Right-clicks an element and reports whether the page claimed the
 * `contextmenu` event, which keeps the browser's own menu from showing.
 *
 * @param page - The page.
 * @param target - The element.
 * @returns Whether the page prevented the browser's menu.
 */
async function rightClick(page: Page, target: Locator): Promise<boolean> {
  await page.evaluate(() => {
    const probe = window as { __acmeMenuPrevented?: boolean | null };
    probe.__acmeMenuPrevented = null;
    // The window hears the event last, once every handler on its way has run.
    window.addEventListener(
      'contextmenu',
      (event) => (probe.__acmeMenuPrevented = event.defaultPrevented),
      { once: true },
    );
  });
  await target.click({ button: 'right' });
  await expect
    .poll(() =>
      page.evaluate(() => (window as { __acmeMenuPrevented?: boolean | null }).__acmeMenuPrevented),
    )
    .not.toBeNull();
  return (await page.evaluate(
    () => (window as { __acmeMenuPrevented?: boolean | null }).__acmeMenuPrevented,
  ))!;
}

test.describe('search menus', () => {
  test.beforeEach(async ({ page, cast }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
  });

  test("a right-click on a cell's link leaves the browser's menu, and elsewhere opens the grid's", async ({
    page,
  }) => {
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    const row = gridRows(page).first();
    await expect(row).toBeVisible();

    // --- The code's link: the browser's own menu, the grid's never opens ---
    const link = (await cellOf(page, row, 'Code')).locator('a.tm-search-host__link');
    await expect(link).toHaveAttribute('href', /\/1\/customers\/\d+/);
    expect(await rightClick(page, link), "the page leaves the link's menu to the browser").toBe(
      false,
    );
    await expect(page.getByRole('menu')).toHaveCount(0);

    // --- The name's cell: the grid's menu ---
    expect(await rightClick(page, await cellOf(page, row, 'Name')), 'the grid takes the menu').toBe(
      true,
    );
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});
