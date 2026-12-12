// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  SALES_BY_CENTER,
  clientHeader,
  pivotGrid,
  reportId,
  reportSettled,
} from '../support/reports';

// The pivot in the page's direction (spec 0034 §6.2, §6.4, §15's RTL row):
// its row header stands at the inline start, the physical right in Arabic,
// and its sticky block sticks to that edge; the left and right arrows
// follow the reading direction, so the arrow toward the inline end moves
// to the next column, and scrolls a pivot wider than its box toward its
// end; such a pivot opens scrolled to its start. The chromium project runs
// the same flows left to right.

/** A viewport narrow enough that the seeded pivot scrolls sideways. */
const NARROW = { width: 600, height: 900 } as const;

/**
 * The element that has the focus, as a locator.
 *
 * @param page - The page.
 * @returns The focused element.
 */
function focused(page: Page): Locator {
  return page.locator('*:focus');
}

/**
 * Opens the seeded pivot in a narrow viewport, where it scrolls sideways.
 *
 * @param page - The page, signed in.
 * @returns The pivot's scroller.
 */
async function openNarrow(page: Page): Promise<Locator> {
  await page.setViewportSize(NARROW);
  const client = await clientHeader(page);
  const id = await reportId(page, client, SALES_BY_CENTER);
  await page.goto(`/1/reports/${id}`);
  await reportSettled(page);
  await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
  const scroller = page.locator('main tm-report-host .tm-pivot__scroller');
  expect(
    await scroller.evaluate((element) => element.scrollWidth > element.clientWidth),
    'the pivot is wider than its box',
  ).toBe(true);
  return scroller;
}

test.describe('pivot rtl', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.admin);
  });

  test('the row header and the sticky block stand at the start, and the arrows follow the reading direction', async ({
    page,
    lang,
  }) => {
    const rtl = lang === 'ar';
    const scroller = await openNarrow(page);
    const row = pivotGrid(page).locator('tbody tr').first();

    // --- The row header at the start edge, the values toward the end ---
    const header = row.getByRole('rowheader');
    const headerBox = (await header.boundingBox())!;
    const valueBox = (await row.locator('td.tm-pivot__value').first().boundingBox())!;
    expect(rtl ? headerBox.x > valueBox.x : headerBox.x < valueBox.x, 'the row header leads').toBe(
      true,
    );

    // --- The sticky block sticks to the start edge ---
    const edges = await row
      .locator('.tm-pivot__sticky')
      .first()
      .evaluate((cell) => {
        const style = getComputedStyle(cell);
        return { left: style.left, right: style.right };
      });
    expect(rtl ? edges.right : edges.left).toBe('0px');

    // --- The arrow toward the inline end moves to the next column, and scrolls toward the end ---
    const opened = Math.abs(await scroller.evaluate((element) => element.scrollLeft));
    await header.focus();
    await expect(header).toBeFocused();
    const toEnd = rtl ? 'ArrowLeft' : 'ArrowRight';
    await page.keyboard.press(toEnd);
    await expect(focused(page)).toHaveAttribute('aria-colindex', '2');
    for (let step = 0; step < 8; step++) {
      await page.keyboard.press(toEnd);
    }
    await expect
      .poll(async () => Math.abs(await scroller.evaluate((element) => element.scrollLeft)))
      .toBeGreaterThan(opened);
    // A right-to-left scroller's offset runs negative from its start.
    const scrolled = await scroller.evaluate((element) => element.scrollLeft);
    expect(rtl ? scrolled < 0 : scrolled > 0, 'scrolled toward the end').toBe(true);

    // --- The arrow toward the start comes back one column ---
    const far = Number(await focused(page).getAttribute('aria-colindex'));
    expect(far).toBeGreaterThan(2);
    await page.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft');
    await expect(focused(page)).toHaveAttribute('aria-colindex', String(far - 1));
  });

  test('a pivot wider than its box opens scrolled to its start', async ({ page, lang }) => {
    const scroller = await openNarrow(page);

    // In Arabic the scroller opens 15 px from its start, the width of its
    // stable scrollbar gutter, so the first data column starts under the
    // sticky block. A known gap, pinned from the offset's read so its fix shows.
    test.fail(
      lang === 'ar',
      'Right to left, the pivot opens scrolled by its scrollbar gutter’s width.',
    );
    expect(await scroller.evaluate((element) => element.scrollLeft)).toBe(0);
  });
});
