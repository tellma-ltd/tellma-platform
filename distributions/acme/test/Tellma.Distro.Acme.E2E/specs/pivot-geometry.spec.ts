// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  SALES_BY_CENTER,
  clientHeader,
  pageAction,
  pivotGrid,
  reportId,
  reportSettled,
} from '../support/reports';
import { type Box, boxes } from '../support/shell';

// The pivot's stable widths (spec 0034 §6.2, §15's UI rules): its column
// widths are fixed before its first paint and do not move when a row
// expands or collapses; a refresh whose values are far wider widens the
// measure columns, never narrows them, and leaves the row header, the
// attribute column and the header rows where they were. It does so on a page
// narrow enough that the data columns have no slack to share, where the
// measures widen, and on one wide enough that they share it, where the wider
// values still fit the measures' shares and no column moves.

/** The viewports the flow runs in: one whose data columns are at their own widths, one whose share slack. */
const VIEWPORTS = {
  'without slack': { width: 600, height: 900 },
  'with slack': { width: 1440, height: 900 },
} as const;

/**
 * The widths of the pivot's columns, in order, as its column group draws them.
 *
 * @param page - The page.
 * @returns The widths, rounded to the pixel.
 */
function columnWidths(page: Page): Promise<number[]> {
  return pivotGrid(page)
    .locator('colgroup col')
    .evaluateAll((columns) =>
      columns.map((column) => Math.round(column.getBoundingClientRect().width)),
    );
}

/**
 * The boxes of the pivot's header cells.
 *
 * @param page - The page.
 * @returns The boxes.
 */
function headerBoxes(page: Page): Promise<Readonly<Record<string, Box>>> {
  return boxes(page, 'main table.tm-pivot__table thead th');
}

test.describe('pivot geometry', () => {
  // The report's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  for (const [name, viewport] of Object.entries(VIEWPORTS)) {
    test(`expand and collapse keep every width; a refresh with wider values only widens the measures, ${name}`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.admin);
      await page.setViewportSize(viewport);
      const client = await clientHeader(page);
      const id = await reportId(page, client, SALES_BY_CENTER);
      await page.goto(`/1/reports/${id}`);
      await reportSettled(page);
      await expect(pivotGrid(page)).toBeVisible();
      const widths = await columnWidths(page);
      const headers = await headerBoxes(page);
      // Whether the columns share slack: the pivot then fits its box.
      const scroller = page.locator('main tm-report-host .tm-pivot__scroller');
      expect(
        await scroller.evaluate((element) => element.scrollWidth <= element.clientWidth),
        'the pivot fits its box',
      ).toBe(name === 'with slack');

      // --- Expand, then collapse, the first row: nothing moves sideways ---
      const first = pivotGrid(page).locator('tbody tr').first();
      await first.locator('.tm-pivot__twisty').click();
      await expect(first).toHaveAttribute('aria-expanded', 'true');
      expect(await columnWidths(page), 'expanded').toEqual(widths);
      expect(await headerBoxes(page), 'expanded').toEqual(headers);
      await first.locator('.tm-pivot__twisty').click();
      await expect(first).toHaveAttribute('aria-expanded', 'false');
      expect(await columnWidths(page), 'collapsed').toEqual(widths);
      expect(await headerBoxes(page), 'collapsed').toEqual(headers);

      // --- A refresh whose values are a billion times larger: wider than their columns ---
      // The context's route, which sees the runs of every tab of the context.
      await page.context().route('**/1/api/web/reports/run', async (route) => {
        const response = await tmFetchRoute(route);
        const result = (await response.json()) as { cube: { cells: unknown[][] } };
        // A value comes as a number, or as a decimal's text, which keeps its precision.
        for (const cell of result.cube.cells) {
          for (let index = 2; index < cell.length; index++) {
            const value = cell[index];
            if (typeof value === 'number') {
              cell[index] = value * 1_000_000_000;
            } else if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) {
              cell[index] = String(Number(value) * 1_000_000_000);
            }
          }
        }
        await route.fulfill({ response, json: result });
      });
      const rerun = page.waitForResponse((response) => response.url().endsWith('/reports/run'));
      await pageAction(page, 'report.refresh').click();
      await rerun;
      // Twelve digits or more, Latin or Arabic-Indic, grouped or not.
      await expect(pivotGrid(page).locator('tbody td.tm-pivot__value').first()).toHaveText(
        /(?:[0-9\u0660-\u0669][,\u066C]?){12,}/u,
      );
      await reportSettled(page);

      // The row header and the attribute keep their widths; each measure column is as wide or wider.
      const wider = await columnWidths(page);
      expect(wider.slice(0, 2), 'the leading columns').toEqual(widths.slice(0, 2));
      for (const [index, width] of wider.entries()) {
        expect(width, `column ${index}`).toBeGreaterThanOrEqual(widths[index]!);
      }
      if (name === 'with slack') {
        expect(wider, 'every share kept').toEqual(widths);
      } else {
        expect(
          wider.slice(2).some((width, index) => width > widths[index + 2]!),
          'a measure widened',
        ).toBe(true);
      }
      // The header rows keep their block offsets and heights.
      const after = await headerBoxes(page);
      for (const [key, box] of Object.entries(headers)) {
        expect({ y: after[key]?.y, height: after[key]?.height }, key).toEqual({
          y: box.y,
          height: box.height,
        });
      }
    });
  }
});
