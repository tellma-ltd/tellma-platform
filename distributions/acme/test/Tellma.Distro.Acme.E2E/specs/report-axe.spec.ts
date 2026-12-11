// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { expectNoAxeViolations, signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { animationsFinished } from '../support/entity';
import {
  REPORT_TEXT,
  SALES_BY_CENTER,
  clientHeader,
  deleteReports,
  freshTitle,
  openStudio,
  pageAction,
  pivotGrid,
  reportHost,
  reportId,
  reportSettled,
  saveReport,
  switchKind,
} from '../support/reports';

// The report pages under axe (spec 0034 §14, WCAG AA), in each project's
// direction: the output's states (spec 0034 §3.3) on the seeded pivot's
// page (ready, loading, no data, too much data, needs fixing and a failed
// run), a report waiting for its required parameter, a chart's table view,
// the share dialog, the studio with every section of a pivot, and a new
// customer's sales card, "Available after saving". The light theme runs on
// PR, the dark one nightly. A failed or held run is the browser context's
// route: the app's service worker may send it, and a page's routes never see
// a worker's requests. The known contrast gaps are pinned as they stand, as
// expected failures, so their fixes show.

/**
 * Why the English light scans of the report page fail: its muted text fails
 * AA's 4.5:1 against the page there.
 */
const MUTED_TEXT =
  'Muted text (#7C8E94 on white, about 3.4:1) fails color-contrast in English: the footer’s "Updated" time and a parameter’s "Default" tag.';

/** Why the studio's light scans fail: its side panels are dark in the light theme. */
const DARK_STUDIO =
  'The studio’s Fields and Definition panels take dark backgrounds in the light theme, so their labels fail color-contrast.';

/** The reports' run route. */
const RUN = '**/1/api/web/reports/run';

/**
 * Scans the page once its finite animations have run, the pointer resting
 * where no control is.
 *
 * @param page - The page.
 */
async function scan(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await animationsFinished(page);
  await expectNoAxeViolations(page);
}

/**
 * Answers the next run with a problem, refreshes, scans the state it shows,
 * and lets runs through again.
 *
 * @param page - The page, on a report.
 * @param status - The problem's status.
 * @param problem - The problem's body.
 * @param state - The state the output shows: an empty state's `data-state`, or `error`.
 */
async function scanProblem(
  page: Page,
  status: number,
  problem: object,
  state: string,
): Promise<void> {
  await page.context().route(RUN, (route) =>
    route.fulfill({
      status,
      contentType: 'application/problem+json',
      body: JSON.stringify(problem),
    }),
  );
  await pageAction(page, 'report.refresh').click();
  // A failed run shows the host's error state, with its reference; the others an empty state of their own.
  if (state === 'error') {
    await expect(reportHost(page)).toHaveAttribute('data-status', 'error');
  } else {
    await expect(reportHost(page).locator(`tm-empty-state[data-state="${state}"]`)).toBeVisible();
  }
  await reportSettled(page);
  await scan(page);
  await page.context().unroute(RUN);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(
    `report pages under axe, ${theme}`,
    { tag: theme === 'dark' ? '@nightly' : [] },
    () => {
      test.use({ colorScheme: theme });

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

      test("the pivot's page in each state of its output", async ({ page, lang }) => {
        test.fail(theme === 'light' && lang === 'en', MUTED_TEXT);
        const id = await reportId(page, client, SALES_BY_CENTER);

        // --- Loading: the first run held ---
        const held: Route[] = [];
        await page.context().route(RUN, (route) => void held.push(route));
        await page.goto(`/1/reports/${id}`);
        await expect(reportHost(page).locator('.tm-report-host__skeleton')).toBeVisible({
          timeout: 15_000,
        });
        await scan(page);
        await Promise.all(held.map((route) => route.fallback()));
        await page.context().unroute(RUN);

        // --- Ready: the pivot, a row expanded ---
        await reportSettled(page);
        await pivotGrid(page)
          .locator('tr[aria-expanded="false"] .tm-pivot__twisty')
          .first()
          .click();
        await expect(pivotGrid(page).locator('tr[aria-expanded="true"]')).toHaveCount(1);
        await scan(page);

        // --- No data: last year ---
        const field = page.locator('main tm-report-parameter-field[data-key="Year"] input');
        await field.fill(String(new Date().getFullYear() - 1));
        await field.press('Enter');
        await expect(
          reportHost(page).locator('tm-empty-state[data-state="no-data"]'),
        ).toBeVisible();
        await scan(page);

        // --- Too much data, needs fixing, and a failed run ---
        await scanProblem(
          page,
          413,
          { code: 'limit-exceeded', arguments: { limit: 'Report.TooManyCells' } },
          'too-much',
        );
        await scanProblem(page, 400, { code: 'query-invalid' }, 'needs-fixing');
        await scanProblem(page, 500, { code: 'server' }, 'error');
      });

      test('a report waiting for its required parameter', async ({ page }) => {
        // A year with no default: the page waits for it, and runs nothing, so it shows no
        // "Updated" time.
        const id = await saveReport(page, client, {
          title: freshTitle('Axe waiting'),
          root: 'acme.SalesInvoiceLine',
          kind: 'List',
          document: {
            formatVersion: 1,
            parameters: [{ key: 'Year', required: true, type: 'Numeric' }],
            filter: 'year(Invoice.PostingDate) = @Year',
            list: { columns: [{ expr: 'Id' }] },
          },
        });
        saved.push(id);
        await page.goto(`/1/reports/${id}`);
        await expect(reportHost(page).locator('tm-empty-state[data-state="waiting"]')).toBeVisible({
          timeout: 15_000,
        });
        await scan(page);
      });

      test("a chart's table view and the share dialog", async ({ page, lang }) => {
        test.fail(theme === 'light' && lang === 'en', MUTED_TEXT);
        const id = await saveReport(page, client, {
          title: freshTitle('Axe chart'),
          root: 'acme.SalesInvoiceLine',
          kind: 'Chart',
          document: {
            formatVersion: 1,
            chart: {
              type: 'column',
              dimensions: [{ expr: 'Center.Name' }],
              measure: { expr: 'sum(Amount)' },
            },
          },
        });
        saved.push(id);
        await page.goto(`/1/reports/${id}`);
        await reportSettled(page);
        await expect(reportHost(page).locator('tm-chart canvas').first()).toBeVisible();
        await scan(page);

        // --- The table view ---
        await pageAction(page, 'report.toggle-table').click();
        await expect(reportHost(page).locator('tm-chart').getByRole('grid')).toBeVisible();
        await scan(page);

        // --- The share dialog, a person's list open ---
        await pageAction(page, 'report.share').click();
        const dialog = page.locator('tm-share-dialog');
        await expect(dialog.locator('[data-tm-people]')).toBeVisible();
        await scan(page);
        await dialog.locator('tm-sharing-picker input').first().fill('sales');
        await expect(page.getByRole('option').first()).toBeVisible();
        await scan(page);
      });

      test('the studio with every section of a pivot', async ({ page, lang }) => {
        test.fail(theme === 'light', DARK_STUDIO);
        await openStudio(page, 'acme.SalesInvoiceLine');
        await scan(page);
        await switchKind(page, REPORT_TEXT[lang].kinds.Pivot);
        await expect(page.locator('tm-studio-terms[data-list="rows"]')).toBeVisible();
        await scan(page);
      });

      test("a new customer's sales card, available after saving", async ({ page, lang }) => {
        await page.goto('/1/customers/new');
        const card = page
          .locator('main tm-details-card')
          .filter({ hasText: REPORT_TEXT[lang].salesByMonth })
          .locator('tm-report-host');
        await expect(card.locator('tm-empty-state[data-state="not-saved"]')).toBeVisible({
          timeout: 15_000,
        });
        await scan(page);
      });
    },
  );
}
