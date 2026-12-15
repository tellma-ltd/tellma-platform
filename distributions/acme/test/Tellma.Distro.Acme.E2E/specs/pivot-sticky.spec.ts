// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { describeShifts, recordShifts, settledShifts } from '../support/layout';
import {
  clientHeader,
  deleteReports,
  expectedSticky,
  freshTitle,
  pivotGrid,
  reportHost,
  reportSettled,
  saveReport,
  stickyCount,
} from '../support/reports';

// The pivot's sticky block (spec 0034 §6.2, §14): below a 300 px host
// nothing sticks; from 300 px the row header sticks, then each attribute
// at its default width while the block fits in 40% of the host. Each width
// of the matrix opens a pivot of the invoice lines by center with no, one
// or two attributes, and the first body row's sticky cells are counted
// against the rule applied to the pivot's own width; the matrix reaches
// every row of the rule's table, three sticky columns included. One pivot
// is then resized across the thresholds: at each width its sticky block
// follows the rule, and nothing shifts but the sticky change, so the row
// header and the attributes keep their boxes. The chromium-ar project runs
// the same tests right to left, where the block sticks to the right edge.

/** The viewport widths of the matrix, in px: a phone below the threshold, a phone, a tablet and three desktops. */
const WIDTHS = [280, 375, 768, 1024, 1280, 1440] as const;

/** The attributes each pivot of the matrix shows beside its row header. */
const ATTRIBUTES = [[], ['Center.Code'], ['Center.Code', 'Center.Name']] as const;

/**
 * The host widths the resized pivot is taken to, in px: one in each row of
 * the two-attribute table, widest first.
 */
const HOST_WIDTHS = [1240, 1040, 820] as const;

/**
 * Saves a pivot of the invoice lines by center, with attributes beside its
 * row header.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param attributes - The attributes' paths.
 * @returns The report's id.
 */
async function savePivot(
  page: Page,
  client: string,
  attributes: readonly string[],
): Promise<number> {
  return saveReport(page, client, {
    title: freshTitle(`Sticky ${attributes.length}`),
    root: 'acme.SalesInvoiceLine',
    kind: 'Pivot',
    document: {
      formatVersion: 1,
      pivot: {
        rows: [{ path: 'Center', expand: false, attributes: attributes.map((path) => ({ path })) }],
        columns: [{ expr: 'quarter(Invoice.PostingDate)' }],
        measures: [{ expr: 'sum(Amount)' }],
        rowTotals: true,
        columnTotals: true,
      },
    },
  });
}

/**
 * The pivot's width, in px.
 *
 * @param page - The page.
 * @returns The width.
 */
async function hostWidth(page: Page): Promise<number> {
  return (await reportHost(page).locator('tm-pivot').boundingBox())!.width;
}

/**
 * The boxes of the first body row's row header and attribute cells, their
 * inline offsets measured from the pivot's start edge, so a box that keeps
 * its place reads the same at any width and in either direction.
 *
 * @param page - The page.
 * @param cells - How many leading cells.
 * @returns The boxes.
 */
async function leadingCells(page: Page, cells: number): Promise<object[]> {
  return pivotGrid(page).evaluate((table, cells) => {
    const edge = table.getBoundingClientRect();
    const rtl = getComputedStyle(table).direction === 'rtl';
    const row = table.querySelector('tbody tr')!;
    return Array.from(row.children)
      .slice(0, cells)
      .map((cell) => {
        const box = cell.getBoundingClientRect();
        const start = rtl ? edge.right - box.right : box.left - edge.left;
        return { start: Math.round(start), width: Math.round(box.width) };
      });
  }, cells);
}

/**
 * The leading cells' boxes once the pivot holds still after a resize. The
 * pivot's widths follow its own ResizeObserver, which reports at the next
 * rendering, and the change detection after it: until then the table keeps
 * the previous box's widths and overflows a narrower one, and right to left
 * Chromium then offsets the scroller by its stable gutter's width, which
 * moves the sticky cells off the table's start edge. The host's own width
 * changes at once, so it tells nothing of this. Each read follows two
 * animation frames, and the boxes are taken once two reads in a row agree.
 *
 * @param page - The page.
 * @param cells - How many leading cells.
 * @returns The boxes.
 */
async function settledLeadingCells(page: Page, cells: number): Promise<object[]> {
  let previous = '';
  let boxes: object[] = [];
  await expect
    .poll(
      async () => {
        await page.evaluate(
          () =>
            new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
        );
        boxes = await leadingCells(page, cells);
        const read = JSON.stringify(boxes);
        const still = read === previous;
        previous = read;
        return still;
      },
      { message: 'the leading cells hold still' },
    )
    .toBe(true);
  return boxes;
}

test.describe('pivot sticky', () => {
  let client = '';
  let saved: number[] = [];

  test.beforeEach(async ({ page, cast }) => {
    saved = [];
    await signInAs(page, cast.admin);
    client = await clientHeader(page);
  });

  test.afterEach(async ({ page }) => {
    await deleteReports(page, client, saved);
  });

  for (const attributes of ATTRIBUTES) {
    test(`with ${attributes.length} attribute(s), the sticky block follows the host's width`, async ({
      page,
    }) => {
      const id = await savePivot(page, client, attributes);
      saved.push(id);

      const seen = new Set<number>();
      for (const width of WIDTHS) {
        // --- The pivot at this width, opened afresh, so its defaults are decided at it ---
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/1/reports/${id}`);
        await reportSettled(page);
        await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
        const host = await hostWidth(page);
        const expected = expectedSticky(host, attributes.length);
        seen.add(expected);

        // --- The first body row's sticky cells, the last of them marked as the block's edge ---
        expect(await stickyCount(page), `at ${width} px (a ${Math.round(host)} px pivot)`).toBe(
          expected,
        );
        const last = pivotGrid(page).locator('tbody tr').first().locator('.tm-pivot__sticky--last');
        await expect(last).toHaveCount(expected === 0 ? 0 : 1);
      }

      // --- The matrix reached every row of the rule: nothing, the row header, and each attribute ---
      expect([...seen].sort()).toEqual(
        Array.from({ length: attributes.length + 2 }, (_, count) => count),
      );
    });
  }

  test('resized across its thresholds, the sticky block follows the width and nothing shifts', async ({
    page,
  }) => {
    const attributes = ['Center.Code', 'Center.Name'] as const;
    const id = await savePivot(page, client, attributes);
    saved.push(id);

    // --- The pivot, wide; the page's chrome beside it measured, so each host width can be set ---
    await page.setViewportSize({ width: 1440, height: 800 });
    await recordShifts(page);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
    const chrome = 1440 - (await hostWidth(page));
    // The first load's own shifts are the warm-launch flows' to judge: only the resizes' count here.
    const resized = await page.evaluate(() => performance.now());

    // --- Each host width in turn: the rule's sticky count, and the leading cells' boxes kept ---
    // From 700 px up the row header and the attributes take fixed default widths, so only the
    // sticky set may change as a threshold is crossed.
    const counts: number[] = [];
    let boxes: object[] | null = null;
    for (const target of HOST_WIDTHS) {
      await page.setViewportSize({ width: Math.round(target + chrome), height: 800 });
      await expect.poll(() => hostWidth(page)).toBeCloseTo(target, -1);
      const host = await hostWidth(page);
      const expected = expectedSticky(host, attributes.length);
      await expect
        .poll(() => stickyCount(page), { message: `a ${Math.round(host)} px pivot` })
        .toBe(expected);
      counts.push(expected);
      // A sticky count equal to the last width's passes before the pivot takes the new width.
      const now = await settledLeadingCells(page, attributes.length + 1);
      if (boxes !== null) {
        expect(now, `the leading cells at a ${Math.round(host)} px pivot`).toEqual(boxes);
      }
      boxes = now;
    }
    // The widths crossed both of the attributes' thresholds.
    expect(counts).toEqual([3, 2, 1]);

    // --- No layout shift was recorded across the crossings ---
    const shifts = (await settledShifts(page)).filter((shift) => shift.startTime > resized);
    expect(
      shifts.map((shift) => shift.value),
      describeShifts(shifts),
    ).toEqual([]);
  });
});
