// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { describeShifts, recordShifts, settledShifts } from '../support/layout';
import {
  clientHeader,
  CREDIT_EXPOSURE_PATH,
  CREDIT_EXPOSURE_RUN,
  deleteReports,
  expandAllRows,
  expectedSticky,
  freshTitle,
  pivotGrid,
  reportHost,
  reportId,
  reportSettled,
  SALES_BY_CENTER,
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
// header and the attributes keep their boxes. Last, the header rows stick
// on a saved report's page: in a window too short for the seeded pivot's
// rows, the rows scroll inside the pivot under its header rows, and the
// page around it does not scroll. A coded report's page, which draws its
// own header over the output, holds the same way: the credit exposure
// report, its run answered with more customers than the window shows,
// scrolls its rows inside its table under its header row, and neither the
// page's header nor the page moves. The chromium-ar project runs the same
// tests right to left, where the block sticks to the right edge.

/** The viewport widths of the matrix, in px: a phone below the threshold, a phone, a tablet and three desktops. */
const WIDTHS = [280, 375, 768, 1024, 1280, 1440] as const;

/** The attributes each pivot of the matrix shows beside its row header. */
const ATTRIBUTES = [[], ['Center.Code'], ['Center.Code', 'Center.Name']] as const;

/**
 * The host widths the resized pivot is taken to, in px: one in each row of
 * the two-attribute table, widest first.
 */
const HOST_WIDTHS = [1240, 1040, 820] as const;

/** A desktop window too short for the seeded pivot's rows once every row is open, and for a long table's. */
const SHORT = { width: 1280, height: 480 } as const;

/** How many customers the credit exposure report's served run lists: far more than {@link SHORT} shows. */
const EXPOSED = 40;

/** A wire cell of a row set's column, as the server sends one. */
type WireCell = string | number | boolean | null;

/**
 * Answers the credit exposure report's runs with the server's own answer,
 * its rows replaced by made-up customers of the same columns. The seed may
 * leave no customer with posted, open invoices, so the server's own run can
 * be empty; the made-up rows give the table more rows than its box shows.
 *
 * @param page - The page, before it opens the report.
 * @param count - How many rows.
 */
async function serveExposure(page: Page, count: number): Promise<void> {
  await page.route(CREDIT_EXPOSURE_RUN, async (route: Route) => {
    const response = await tmFetchRoute(route);
    const result = (await response.json()) as {
      table: {
        rows: { columns: { type: string; scale?: number }[]; rows: WireCell[][] };
        count: number;
      };
    };
    const { columns } = result.table.rows;
    // Each cell as its column's type reads on the wire: a whole number as a number, a decimal as its text.
    const cell = (column: { type: string; scale?: number }, row: number): WireCell =>
      column.type === 'Bool'
        ? false
        : column.type === 'Numeric'
          ? (column.scale ?? 0) === 0
            ? 1_000_000 + row
            : `${(row + 1) * 100}.0000`
          : column.type === 'String'
            ? `Customer ${row + 1}`
            : null;
    result.table.rows.rows = Array.from({ length: count }, (_, row) =>
      columns.map((column) => cell(column, row)),
    );
    result.table.count = count;
    await route.fulfill({ response, json: result });
  });
}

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
      formatVersion: 2,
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
 * Waits until a frame has rendered since the call: the frame whose resize
 * observers report the last resize, and so what the pivot has drawn for it.
 * Until then a read forces a layout of the previous widths at the new size.
 *
 * @param page - The page.
 */
async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

/** What one frame of the pivot paints: its width, its sticky count and its leading cells' boxes. */
interface PaintedFrame {
  /** The pivot's width, in px. */
  readonly host: number;
  /** The first body row's sticky cells. */
  readonly sticky: number;
  /** The leading cells' boxes, as {@link leadingCells} reads them. */
  readonly boxes: object[];
}

/** The window property the frame recorder keeps its frames in. */
const FRAMES = '__tmPivotFrames';

/**
 * Records what the pivot paints in every frame that observes a resize of it.
 * A ResizeObserver made after the pivot's own reports after it in the same
 * frame, once layout is done and before the paint, so it reads what that
 * frame paints: a pivot that drew its new widths only in a later frame would
 * show the previous widths, and the previous sticky set, here.
 *
 * @param page - The page, with the pivot drawn.
 * @param cells - How many leading cells.
 */
async function recordFrames(page: Page, cells: number): Promise<void> {
  await reportHost(page)
    .locator('tm-pivot')
    .evaluate(
      (pivot, { cells, key }) => {
        const frames: PaintedFrame[] = [];
        (window as unknown as Record<string, PaintedFrame[]>)[key] = frames;
        new ResizeObserver(() => {
          const table = pivot.querySelector('table.tm-pivot__table')!;
          const edge = table.getBoundingClientRect();
          const rtl = getComputedStyle(table).direction === 'rtl';
          const row = table.querySelector('tbody tr')!;
          frames.push({
            host: pivot.getBoundingClientRect().width,
            sticky: row.querySelectorAll('.tm-pivot__sticky').length,
            boxes: Array.from(row.children)
              .slice(0, cells)
              .map((cell) => {
                const box = cell.getBoundingClientRect();
                const start = rtl ? edge.right - box.right : box.left - edge.left;
                return { start: Math.round(start), width: Math.round(box.width) };
              }),
          });
        }).observe(pivot);
      },
      { cells, key: FRAMES },
    );
}

/**
 * The frames {@link recordFrames} has recorded.
 *
 * @param page - The page.
 * @returns The frames, in order.
 */
async function recordedFrames(page: Page): Promise<PaintedFrame[]> {
  return page.evaluate(
    (key) => (window as unknown as Record<string, PaintedFrame[]>)[key] ?? [],
    FRAMES,
  );
}

test.describe('pivot sticky', () => {
  // The pivot's chunk and the frames the resize records, which the worker's install on the first
  // page would hold back: the sticky block is not about the worker.
  blockServiceWorker();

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

    // Every frame that observes a resize is recorded, so a frame painted with the previous widths shows.
    await recordFrames(page, attributes.length + 1);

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
      // A sticky count equal to the last width's passes before the pivot has drawn the new width.
      await nextFrame(page);
      const now = await leadingCells(page, attributes.length + 1);
      if (boxes !== null) {
        expect(now, `the leading cells at a ${Math.round(host)} px pivot`).toEqual(boxes);
      }
      boxes = now;
    }
    // The widths crossed both of the attributes' thresholds.
    expect(counts).toEqual([3, 2, 1]);

    // --- Each frame that observed a resize painted the rule's sticky block and kept the boxes ---
    // Right to left, a frame of the previous widths would overflow the narrower scroller, which
    // Chromium offsets by its stable gutter, moving the sticky cells off the table's start edge.
    const frames = await recordedFrames(page);
    expect(frames.length, 'frames observed resizing').toBeGreaterThanOrEqual(HOST_WIDTHS.length);
    for (const frame of frames) {
      const label = `the frame that observed a ${Math.round(frame.host)} px pivot`;
      expect(frame.sticky, label).toBe(expectedSticky(frame.host, attributes.length));
      expect(frame.boxes, label).toEqual(boxes);
    }

    // --- No layout shift was recorded across the crossings ---
    const shifts = (await settledShifts(page)).filter((shift) => shift.startTime > resized);
    expect(
      shifts.map((shift) => shift.value),
      describeShifts(shifts),
    ).toEqual([]);
  });

  test('a saved pivot taller than its page scrolls in its own box, under header rows that stay put', async ({
    page,
  }) => {
    // --- The seeded pivot, every row open, in a window too short for its rows ---
    await page.setViewportSize(SHORT);
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expandAllRows(page);

    // --- The pivot is as tall as the page leaves it: its own box overflows, the page's does not ---
    // Spec 0034 §3.3 keeps the header, the bar and the footer in place, and §6.2 the pivot's header
    // rows at the top: the rows scroll inside the pivot, so the page around it has nothing to scroll.
    const scroller = reportHost(page).locator('.tm-pivot__scroller');
    const band = page.locator('main .tm-details__band');
    await expect
      .poll(() => scroller.evaluate((box) => box.scrollHeight - box.clientHeight), {
        message: 'the rows overflow the pivot',
      })
      .toBeGreaterThan(0);
    expect(
      await band.evaluate((box) => box.scrollHeight - box.clientHeight),
      'the page overflows',
    ).toBeLessThanOrEqual(0);

    // --- Scrolled with the wheel over the rows: the rows move, the header rows and the page do not ---
    // Opening the rows scrolled the pivot to each one clicked: back to the top first. The header
    // cells are what sticks, not their row, so a cell of the last header row is measured.
    await scroller.evaluate((box) => box.scrollTo({ top: 0 }));
    const header = pivotGrid(page).locator('thead th').last();
    const before = await header.boundingBox();
    const area = (await scroller.boundingBox())!;
    await page.mouse.move(area.x + area.width / 2, area.y + area.height - 20);
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => scroller.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
    expect(await header.boundingBox(), 'a header cell').toEqual(before);
    expect(await band.evaluate((box) => box.scrollTop), "the page's scroll").toBe(0);
  });

  test('a coded report taller than its page scrolls in its own box, under a header and a header row that stay put', async ({
    page,
  }) => {
    // --- The credit exposure report, its run answered with many customers, in a window too short for them ---
    await serveExposure(page, EXPOSED);
    await page.setViewportSize(SHORT);
    await page.goto(CREDIT_EXPOSURE_PATH);
    await reportSettled(page);

    // --- The output is as tall as the page leaves it under its header: its table overflows, the page does not ---
    // Spec 0034 §3.3 and §10.1 keep the header, its parameter band and the footer in place: the
    // rows scroll inside the table, so the shell's main, which scrolls the page, has nothing to scroll.
    const scroller = reportHost(page).locator('tm-report-table .tm-grid__scroller');
    const main = page.locator('main');
    await expect
      .poll(() => scroller.evaluate((box) => box.scrollHeight - box.clientHeight), {
        message: 'the rows overflow the table',
      })
      .toBeGreaterThan(0);
    expect(
      await main.evaluate((box) => box.scrollHeight - box.clientHeight),
      'the page overflows',
    ).toBeLessThanOrEqual(0);

    // --- Scrolled with the wheel over the page's header: nothing moves ---
    const title = page.locator('main h1');
    const titleBefore = await title.boundingBox();
    const heading = (await page.locator('main tm-page-header').boundingBox())!;
    await page.mouse.move(heading.x + heading.width / 2, heading.y + 4);
    await page.mouse.wheel(0, 2000);
    // A wheel scroll lands in a later frame: two frames on, a page that could scroll has.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(await title.boundingBox(), "the page's title, the wheel over the header").toEqual(
      titleBefore,
    );
    expect(await main.evaluate((box) => box.scrollTop), "the page's scroll").toBe(0);

    // --- Scrolled with the wheel over the rows: the rows move, the header row, the title and the page do not ---
    const header = scroller.locator('[role="columnheader"]').first();
    const before = await header.boundingBox();
    const area = (await scroller.boundingBox())!;
    await page.mouse.move(area.x + area.width / 2, area.y + area.height - 20);
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => scroller.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
    expect(await header.boundingBox(), 'a header cell').toEqual(before);
    expect(await title.boundingBox(), "the page's title, the wheel over the rows").toEqual(
      titleBefore,
    );
    expect(await main.evaluate((box) => box.scrollTop), "the page's scroll").toBe(0);
  });
});
