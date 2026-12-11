// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { type TmAxeViolation, signInAs, tmAxeViolations } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { DETAILS_TEXT } from '../support/details';
import { animationsFinished } from '../support/entity';
import {
  EMPTY_YEAR,
  KNOWN_CONTRAST,
  REPORT_TEXT,
  SALES_BY_CENTER,
  chooseMenuItem,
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
  withoutKnownContrast,
} from '../support/reports';

// The report pages under axe (spec 0034 §14, WCAG AA), in each project's
// direction: every state of the output (spec 0034 §3.3) on the seeded
// pivot's page (loading, a first run still going and then cancelled, ready,
// reloading, no data, an invalid argument with its field's message, too much
// data, needs fixing, a failed calculation, and a failed run), a report waiting
// for its required parameter, a chart's table view, the share dialog, a
// saved report's delete confirmation and change of owner, the studio with
// every section of each kind, and a new customer's sales card, "Available
// after saving". The light theme runs on PR, the dark one nightly. A failed
// or held run is the browser context's route: the app's service worker may
// send it, and a page's routes never see a worker's requests.
//
// Every scan runs every rule. The known contrast gaps alone are left out of
// it, by rule and element, so every other rule still holds on those
// surfaces; a test per gap pins it, so its fix shows.

/** The reports' run route. */
const RUN = '**/1/api/web/reports/run';

/** The known contrast gaps every scan here leaves out: the report page's muted text and the studio's panels. */
const KNOWN_GAPS: readonly string[] = [
  KNOWN_CONTRAST.footerTime,
  KNOWN_CONTRAST.parameterDefault,
  KNOWN_CONTRAST.studioPanels,
];

/**
 * Lets the page's finite animations run, the pointer resting where no
 * control is, and returns what axe finds.
 *
 * @param page - The page.
 * @returns The violations.
 */
async function violations(page: Page): Promise<readonly TmAxeViolation[]> {
  await page.mouse.move(0, 0);
  await animationsFinished(page);
  return tmAxeViolations(page);
}

/**
 * Scans the page and asserts that it violates no rule, the known contrast
 * gaps aside.
 *
 * @param page - The page.
 * @param state - What the page shows, for the assertion's message.
 */
async function scan(page: Page, state: string): Promise<void> {
  const unknown = await withoutKnownContrast(page, await violations(page), KNOWN_GAPS);
  expect(unknown, `axe violations in ${state}`).toEqual([]);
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
  await scan(page, `the ${state} state`);
  await page.context().unroute(RUN);
}

/**
 * Opens an item of a saved report's More actions menu.
 *
 * @param page - The page, on a saved report.
 * @param name - The item's name.
 */
async function moreAction(page: Page, name: string): Promise<void> {
  await page.locator('main button[aria-haspopup="menu"]').click();
  await chooseMenuItem(page, name);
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

      test("the pivot's page in each state of its output", async ({ page }) => {
        const id = await reportId(page, client, SALES_BY_CENTER);

        // --- Loading: the first run held ---
        const held: Route[] = [];
        await page.context().route(RUN, (route) => void held.push(route));
        await page.goto(`/1/reports/${id}`);
        await expect(reportHost(page).locator('.tm-report-host__skeleton')).toBeVisible({
          timeout: 15_000,
        });
        await scan(page, 'the loading state');

        // --- Still running past two seconds: Cancel shows; with nothing held, the report stops ---
        const cancel = reportHost(page).locator('.tm-report-host__slow button');
        await expect(cancel).toBeVisible({ timeout: 10_000 });
        await scan(page, 'a run still going');
        await cancel.click();
        const cancelled = reportHost(page).locator('tm-empty-state[data-state="cancelled"]');
        await expect(cancelled).toBeVisible();
        await scan(page, 'the cancelled state');
        // The cancelled run's request was aborted by the page: its route has nothing left to answer.
        await page.context().unroute(RUN);
        held.length = 0;

        // --- Ready: Run again, the pivot, a row expanded ---
        await cancelled.getByRole('button').click();
        await reportSettled(page);
        await pivotGrid(page)
          .locator('tr[aria-expanded="false"] .tm-pivot__twisty')
          .first()
          .click();
        await expect(pivotGrid(page).locator('tr[aria-expanded="true"]')).toHaveCount(1);
        await scan(page, 'the ready state');

        // --- Reloading: a refresh held, the output dimmed under the bar ---
        await page.context().route(RUN, (route) => void held.push(route));
        await pageAction(page, 'report.refresh').click();
        await expect(reportHost(page).locator('.tm-report-host__body--reloading')).toBeVisible();
        await expect.poll(() => held.length).toBe(1);
        await scan(page, 'the reloading state');
        // Released before the route goes: an unroute settles the requests it still holds.
        await Promise.all(held.splice(0).map((route) => route.continue()));
        await page.context().unroute(RUN);
        await reportSettled(page);

        // --- No data: a year without sales ---
        const field = page.locator('main tm-report-parameter-field[data-key="Year"] input');
        await field.fill(String(EMPTY_YEAR));
        await field.press('Enter');
        await expect(
          reportHost(page).locator('tm-empty-state[data-state="no-data"]'),
        ).toBeVisible();
        await scan(page, 'the no-data state');

        // --- An invalid argument: the field marked, its message shown while it has focus ---
        await scanProblem(
          page,
          422,
          {
            code: 'validation',
            status: 422,
            errors: [
              {
                code: 'Report.ArgumentInvalid',
                path: 'arguments.Year',
                arguments: { key: 'Year', type: 'Numeric' },
              },
            ],
          },
          'waiting',
        );
        // Focused directly: the scan needs the message shown, and the keyboard flows cover the tab order.
        await field.focus();
        await expect(page.locator('tm-error-popover')).toBeVisible();
        await scan(page, "an invalid argument's message");

        // --- Too much data, needs fixing, a failed calculation, and a failed run ---
        await scanProblem(
          page,
          413,
          { code: 'limit-exceeded', arguments: { limit: 'Report.TooManyCells' } },
          'too-much',
        );
        await scanProblem(page, 400, { code: 'query-invalid' }, 'needs-fixing');
        await scanProblem(
          page,
          422,
          {
            code: 'validation',
            status: 422,
            errors: [
              {
                code: 'Report.MeasureFailed',
                path: '',
                arguments: {
                  reason: 'divide-by-zero',
                  pointer: '/pivot/measures/0',
                  row: ['Head office'],
                  column: [],
                },
              },
            ],
          },
          'measure',
        );
        await scanProblem(page, 500, { code: 'server' }, 'error');
      });

      test('a report waiting for its required parameter', async ({ page }) => {
        // A year with no default: the page waits for it, and runs nothing.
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
        await scan(page, 'the waiting state');
      });

      test("a chart's table view and a saved report's dialogs", async ({ page, lang }) => {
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
        await scan(page, 'the chart');

        // --- The table view ---
        await pageAction(page, 'report.toggle-table').click();
        await expect(reportHost(page).locator('tm-chart').getByRole('grid')).toBeVisible();
        await scan(page, "the chart's table view");

        // --- The share dialog, a person's list open ---
        await pageAction(page, 'report.share').click();
        const dialog = page.locator('tm-share-dialog');
        await expect(dialog.locator('[data-tm-people]')).toBeVisible();
        await scan(page, 'the share dialog');
        await dialog.locator('tm-sharing-picker input').first().fill('sales');
        await expect(page.getByRole('option').first()).toBeVisible();
        await scan(page, "the share dialog's people list");
        // One Escape closes the list, the next the dialog.
        await page.keyboard.press('Escape');
        await expect(page.getByRole('option')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();

        // --- The change of owner ---
        await moreAction(page, REPORT_TEXT[lang].transfer);
        const transfer = page
          .getByRole('dialog')
          .filter({ has: page.locator('tm-transfer-dialog') });
        await expect(transfer.locator('tm-sharing-picker')).toBeVisible();
        await scan(page, 'the change of owner');
        await page.keyboard.press('Escape');
        await expect(transfer).toBeHidden();

        // --- The delete confirmation, left with its Cancel ---
        await moreAction(page, DETAILS_TEXT[lang].delete);
        const confirm = page.getByRole('alertdialog');
        await expect(confirm).toBeVisible();
        await scan(page, 'the delete confirmation');
        await page.keyboard.press('Escape');
        await expect(confirm).toBeHidden();
      });

      test('the studio with every section of each kind', async ({ page, lang }) => {
        await openStudio(page, 'acme.SalesInvoiceLine');
        await scan(page, "the list's studio");
        for (const kind of ['Summary', 'Pivot', 'Chart'] as const) {
          await switchKind(page, REPORT_TEXT[lang].kinds[kind]);
          // The kind's own sections: a summary's having, a pivot's rows, a chart's type.
          const section = { Summary: 'having', Pivot: 'rows', Chart: 'chartType' }[kind];
          await expect(
            page.locator(`tm-studio-definition [data-section="${section}"]`),
          ).toBeVisible();
          await scan(page, `the ${kind.toLowerCase()}'s studio`);
        }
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
        await scan(page, "the card's not-saved state");
      });

      test("the known contrast gap of the report page's muted text", async ({ page, lang }) => {
        // The seeded pivot's page shows both muted texts: the footer's time and the Year's "Default" tag.
        const id = await reportId(page, client, SALES_BY_CENTER);
        await page.goto(`/1/reports/${id}`);
        await reportSettled(page);
        await expect(reportHost(page).locator(KNOWN_CONTRAST.footerTime)).toBeVisible();
        await expect(page.locator(`main ${KNOWN_CONTRAST.parameterDefault}`).first()).toBeVisible();

        // The gap the scans above leave out, pinned from the scan so its fix shows: in the light
        // theme the muted text fails in English.
        test.fail(
          theme === 'light' && lang === 'en',
          "The report page's muted text fails contrast.",
        );
        const found = (await violations(page)).filter(
          (violation) => violation.id === 'color-contrast',
        );
        expect(found, `contrast in ${lang}`).toEqual([]);
      });

      test("the known contrast gap of the studio's panels", async ({ page, lang }) => {
        await openStudio(page, 'acme.SalesInvoiceLine');
        await expect(page.locator(KNOWN_CONTRAST.studioPanels).first()).toBeVisible();

        // The gap the scans above leave out, pinned from the scan so its fix shows: in the light
        // theme the dark side panels fail in both languages. The muted text the studio's preview
        // may show is the other gap's, which its own test pins, so it is left out here.
        test.fail(theme === 'light', "The studio's panels fail contrast.");
        const found = (
          await withoutKnownContrast(page, await violations(page), [
            KNOWN_CONTRAST.footerTime,
            KNOWN_CONTRAST.parameterDefault,
          ])
        ).filter((violation) => violation.id === 'color-contrast');
        expect(found, `contrast in ${lang}`).toEqual([]);
      });
    },
  );
}
