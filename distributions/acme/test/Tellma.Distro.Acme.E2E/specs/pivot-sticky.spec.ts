// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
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
// against the rule applied to the pivot's own width. The chromium-ar
// project runs the same matrix right to left, where the block sticks to the
// right edge.

/** The viewport widths of the matrix, in px: a phone below the threshold, a phone, a tablet and two desktops. */
const WIDTHS = [280, 375, 768, 1024, 1280] as const;

/** The attributes each pivot of the matrix shows beside its row header. */
const ATTRIBUTES = [[], ['Center.Code'], ['Center.Code', 'Center.Name']] as const;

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
      const id = await saveReport(page, client, {
        title: freshTitle(`Sticky ${attributes.length}`),
        root: 'acme.SalesInvoiceLine',
        kind: 'Pivot',
        document: {
          formatVersion: 1,
          pivot: {
            rows: [
              { path: 'Center', expand: false, attributes: attributes.map((path) => ({ path })) },
            ],
            columns: [{ expr: 'quarter(Invoice.PostingDate)' }],
            measures: [{ expr: 'sum(Amount)' }],
            rowTotals: true,
            columnTotals: true,
          },
        },
      });
      saved.push(id);

      for (const width of WIDTHS) {
        // --- The pivot at this width, opened afresh, so its defaults are decided at it ---
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/1/reports/${id}`);
        await reportSettled(page);
        await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
        const host = (await reportHost(page).locator('tm-pivot').boundingBox())!;
        const expected = expectedSticky(host.width, attributes.length);

        // --- The first body row's sticky cells, the last of them marked as the block's edge ---
        expect(
          await stickyCount(page),
          `at ${width} px (a ${Math.round(host.width)} px pivot)`,
        ).toBe(expected);
        const last = pivotGrid(page).locator('tbody tr').first().locator('.tm-pivot__sticky--last');
        await expect(last).toHaveCount(expected === 0 ? 0 : 1);
      }
    });
  }
});
