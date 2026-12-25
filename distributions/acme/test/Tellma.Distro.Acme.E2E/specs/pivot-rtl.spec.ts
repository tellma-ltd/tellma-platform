// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { deleteDashboards, saveDashboard, tile, tilesSettled } from '../support/dashboards';
import {
  SALES_BY_CENTER,
  clientHeader,
  freshTitle,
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
// the same flows left to right. Headless Chromium hides scrollbars, so the
// file runs it with classic ones shown, which take room from the content:
// a vertical one that comes takes its room at the columns' end, so no column
// moves or narrows, and the pivot still opens at its start.

test.use({
  launchOptions: {
    args: ['--ignore-certificate-errors'],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
});

/** A viewport narrow enough that the seeded pivot scrolls sideways. */
const NARROW = { width: 600, height: 900 } as const;

/** The viewports the tile flow runs in: one where the pivot scrolls sideways, one where it fits its tile. */
const TILE_VIEWPORTS = {
  'scrolling sideways': NARROW,
  'with slack': { width: 1440, height: 900 },
} as const;

/**
 * The pivot's columns as the next frame paints them: each one's offset from
 * the scroller's inline start and its width, rounded to the pixel. A read
 * between frames can see a layout before the resize observers have run.
 *
 * @param scroller - The pivot's scroller.
 * @param rtl - Whether the page reads right to left.
 * @returns The offsets and widths, in order.
 */
async function columnPlaces(
  scroller: Locator,
  rtl: boolean,
): Promise<(readonly [number, number])[]> {
  await scroller.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  return scroller.evaluate((element, rtl) => {
    const edge = element.getBoundingClientRect();
    return [...element.querySelectorAll('colgroup col')].map((column) => {
      const box = column.getBoundingClientRect();
      const offset = rtl ? edge.right - box.right : box.left - edge.left;
      return [Math.round(offset), Math.round(box.width)] as const;
    });
  }, rtl);
}

/**
 * The width a vertical scrollbar takes from the scroller: 0 while none shows.
 *
 * @param scroller - The pivot's scroller.
 * @returns The width, px.
 */
function verticalBar(scroller: Locator): Promise<number> {
  return scroller.evaluate((element: HTMLElement) => element.offsetWidth - element.clientWidth);
}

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
  // The report's and the dashboard's chunks load on their first visit, which the worker's install
  // would hold.
  blockServiceWorker();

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
    // The focus follows the active cell once the grid renders, which can be
    // after the presses and the scroll, so the check waits for it to reach
    // the ninth column after the row header, or the row's last.
    const columns = Number(await pivotGrid(page).getAttribute('aria-colcount'));
    const far = Math.min(1 + 9, columns);
    expect(far, 'the pivot has columns past the second').toBeGreaterThan(2);
    await expect(focused(page)).toHaveAttribute('aria-colindex', String(far));
    await page.keyboard.press(rtl ? 'ArrowRight' : 'ArrowLeft');
    await expect(focused(page)).toHaveAttribute('aria-colindex', String(far - 1));
  });

  test('a pivot wider than its box opens scrolled to its start', async ({ page }) => {
    const scroller = await openNarrow(page);

    // Right to left too: no scrollbar's width is left between the scroller's
    // start and the row headers' block, so the first data column starts
    // beside the block, not under it.
    expect(await scroller.evaluate((element) => element.scrollLeft)).toBe(0);
  });

  // On the report page the pivot grows with its rows and the page scrolls; a dashboard's tile holds it
  // in a fixed box, where the pivot scrolls its own rows. In a narrow tile the pivot scrolls sideways;
  // in a wide one its columns share the slack and leave the scrollbar's room free.
  for (const [name, viewport] of Object.entries(TILE_VIEWPORTS)) {
    test(`in a tile, a vertical scrollbar that comes takes its room at the columns’ end and moves none, ${name}`, async ({
      page,
      lang,
    }) => {
      const rtl = lang === 'ar';
      const sideways = name === 'scrolling sideways';
      await page.setViewportSize(viewport);
      const client = await clientHeader(page);
      const pivot = await reportId(page, client, SALES_BY_CENTER);
      const saved = await saveDashboard(page, client, {
        title: freshTitle('Pivot scrollbar'),
        widgets: [{ type: 'core.report', reportId: pivot, x: 0, y: 0, w: 12, h: 9 }],
      });
      try {
        await page.goto(`/1/dashboards/${saved.id}`);
        await tilesSettled(page);
        const card = tile(page, saved.widgetIds[0]!);
        const scroller = card.locator('.tm-pivot__scroller');
        await expect(card.locator('tbody tr').first()).toBeVisible();
        const overflows = () =>
          scroller.evaluate((element) => element.scrollWidth > element.clientWidth);

        // --- Opened at its start, with no vertical scrollbar; sideways, a classic horizontal one under it ---
        expect(await overflows(), 'wider than its box').toBe(sideways);
        expect(
          await scroller.evaluate(
            (element: HTMLElement) => element.offsetHeight - element.clientHeight > 0,
          ),
          'a classic horizontal scrollbar',
        ).toBe(sideways);
        expect(await verticalBar(scroller), 'no vertical scrollbar yet').toBe(0);
        expect(await scroller.evaluate((element) => element.scrollLeft)).toBe(0);
        const opened = await columnPlaces(scroller, rtl);

        // --- Rows expand until they overflow the box: a vertical scrollbar comes ---
        const collapsed = card.locator('tr[aria-expanded="false"] .tm-pivot__twisty');
        for (let opening = 0; opening < 10 && (await verticalBar(scroller)) === 0; opening++) {
          const rows = await card.locator('tbody tr').count();
          await collapsed.first().click();
          await expect.poll(() => card.locator('tbody tr').count()).toBeGreaterThan(rows);
        }
        expect(await verticalBar(scroller), 'a classic vertical scrollbar').toBeGreaterThan(0);

        // Every column keeps its offset from the inline start and its width, the pivot its start,
        // and a pivot that fitted its box still fits it beside the scrollbar.
        expect(await columnPlaces(scroller, rtl)).toEqual(opened);
        expect(await scroller.evaluate((element) => element.scrollLeft)).toBe(0);
        expect(await overflows(), 'wider than its box beside the scrollbar').toBe(sideways);
      } finally {
        await deleteDashboards(page, client, [saved.id]);
      }
    });
  }
});
