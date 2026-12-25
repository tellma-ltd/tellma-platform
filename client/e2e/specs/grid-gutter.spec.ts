// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test, type Page } from '@playwright/test';

import { activateCell, cell, gotoGrid, gridScroller } from '../support/grid';

/**
 * The scrollbar gutter. Headless Chromium hides scrollbars,
 * so this file relaunches it with classic scrollbars shown: no gutter is
 * reserved, so while the rows fit, the header and the rows run to the
 * scroller's inner edge; once they overflow, the bar takes its room from
 * the inline end, so no column moves, and the active cell must clear it. (Hidden, the scrollbars leave a gutter
 * that Chromium still reserves while capping the scroll range as if it
 * were not there, so only a run with scrollbars shown can tell whether the
 * last column clears it.)
 */

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test.skip(({ browserName }) => browserName !== 'chromium', 'the scrollbar switch is Chromium-only');

/** The vertical scrollbar's width, in viewport pixels: none while the rows fit. */
async function gutter(page: Page): Promise<number> {
  return gridScroller(page).evaluate((scroller: HTMLElement) => {
    const style = getComputedStyle(scroller);
    const left = parseFloat(style.borderLeftWidth);
    const right = parseFloat(style.borderRightWidth);
    return scroller.offsetWidth - scroller.clientWidth - left - right;
  });
}

/**
 * The column headers' boxes, as `[x, width]` in viewport pixels, as the
 * next frame paints them. A read between frames can see the layout before
 * the resize observer that keeps the columns still has run; the frame never
 * paints that layout.
 */
async function columnBoxes(page: Page): Promise<(readonly [number, number])[]> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  return page.locator('.tm-grid__colhdr').evaluateAll((headers) =>
    headers.map((header) => {
      const box = header.getBoundingClientRect();
      return [box.x, box.width] as const;
    }),
  );
}

/** The scroller's inner edge at the inline end, in viewport pixels. */
async function innerEnd(page: Page): Promise<number> {
  return gridScroller(page).evaluate((scroller: HTMLElement) => {
    const rect = scroller.getBoundingClientRect();
    const style = getComputedStyle(scroller);
    return style.direction === 'rtl'
      ? rect.left + parseFloat(style.borderLeftWidth)
      : rect.right - parseFloat(style.borderRightWidth);
  });
}

for (const dir of ['ltr', 'rtl'] as const) {
  test.describe(`scrollbar gutter (${dir})`, () => {
    test.beforeEach(async ({ page }) => {
      await gotoGrid(page, 'grid-search-page', { dir });
    });

    test("a short result's header and rows run to the scroller's edge, and the bar takes its room once they overflow", async ({
      page,
    }) => {
      await page.getByTestId('search').fill('Item 99');
      await expect(gridScroller(page)).toHaveAttribute('aria-rowcount', '2');
      // Nothing to scroll: no strip is kept for a bar.
      expect(await gutter(page)).toBe(0);
      const edge = await innerEnd(page);
      for (const locator of [
        page.locator('.tm-grid__header'),
        page.locator('.tm-grid__row').first(),
      ]) {
        const box = (await locator.boundingBox())!;
        expect(dir === 'ltr' ? box.x + box.width : box.x).toBeCloseTo(edge, 0);
      }

      await page.getByTestId('search').fill('');
      await expect(gridScroller(page)).not.toHaveAttribute('aria-rowcount', '2');
      await expect.poll(() => gutter(page)).toBeGreaterThan(0);
    });

    test('the columns keep their places and widths as the scrollbar comes and goes', async ({
      page,
    }) => {
      await page.getByTestId('search').fill('Item 99');
      await expect(gridScroller(page)).toHaveAttribute('aria-rowcount', '2');
      expect(await gutter(page)).toBe(0);
      const fit = await columnBoxes(page);

      // The rows overflow: the bar takes its room from the inline end alone.
      await page.getByTestId('search').fill('');
      await expect.poll(() => gutter(page)).toBeGreaterThan(0);
      const overflowing = await columnBoxes(page);
      expect(overflowing).toHaveLength(fit.length);
      overflowing.forEach(([x, width], index) => {
        // Within a device pixel: the bar's width is a whole number of them.
        expect(Math.abs(x - fit[index][0])).toBeLessThan(1);
        expect(Math.abs(width - fit[index][1])).toBeLessThan(1);
      });

      // And fit again: the bar goes, and the columns are where they were.
      await page.getByTestId('search').fill('Item 99');
      await expect.poll(() => gutter(page)).toBe(0);
      expect(await columnBoxes(page)).toEqual(fit);
    });
  });
}

/** The editable story's last data column (the due date). */
const LAST_COL = 8;

for (const dir of ['ltr', 'rtl'] as const) {
  test(`arrowing onto the last column clears the scrollbar gutter (${dir})`, async ({ page }) => {
    await gotoGrid(page, 'grid-editable', { dir });
    await activateCell(page, 0, 0);
    for (let col = 0; col < LAST_COL; col++) {
      await page.keyboard.press(dir === 'ltr' ? 'ArrowRight' : 'ArrowLeft');
    }
    await expect(cell(page, 0, LAST_COL)).toBeFocused();

    // The scroller's border box counts the vertical scrollbar's gutter as
    // visible space; the cell has to clear the CLIENT box.
    const viewport = await gridScroller(page).evaluate((element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      const gutter = element.offsetWidth - element.clientWidth;
      const rtl = getComputedStyle(element).direction === 'rtl';
      return { left: rect.left + (rtl ? gutter : 0), right: rect.right - (rtl ? 0 : gutter) };
    });
    expect(viewport.right - viewport.left).toBeLessThan(
      (await gridScroller(page).boundingBox())!.width - 4,
    );
    const box = (await cell(page, 0, LAST_COL).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(viewport.left - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.right + 1);
  });
}
