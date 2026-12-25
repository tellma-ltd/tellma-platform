// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { type TmAxeViolation, signInAs, tmAxeViolations } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { DETAILS_TEXT } from '../support/details';
import { animationsFinished } from '../support/entity';
import {
  EMPTY_YEAR,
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
// or held run is the browser context's route, which sees every tab's runs.
//
// Every scan runs every rule. Two tests read the contrast of the texts that
// once failed it on their own: the report page's muted footer time and
// "Default" tag, and the studio's dark panel inside the light theme.

/** The reports' run route. */
const RUN = '**/1/api/web/reports/run';

/** A report host's footer "Updated" time, in muted text. */
const FOOTER_TIME = '.tm-report-host__updated > time';

/** A parameter's "Default" tag, in muted text. */
const PARAMETER_DEFAULT = '.tm-report-parameter-field__default';

/** The studio's Fields and Definition panels' labels and pills, on the panel's dark scope in either theme. */
const STUDIO_PANELS = '.tm-path-picker__label, .tm-path-picker__pill';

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
 * Scans the page and asserts that it violates no rule.
 *
 * @param page - The page.
 * @param state - What the page shows, for the assertion's message.
 */
async function scan(page: Page, state: string): Promise<void> {
  expect(await violations(page), `axe violations in ${state}`).toEqual([]);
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

/**
 * Waits until the studio's preview and definition are drawn with their
 * bindings applied, so a scan reads their controls' names.
 *
 * @param page - The page, on the studio.
 */
async function studioDrawn(page: Page): Promise<void> {
  // Both are deferred blocks that land when their code arrives. A deferred block's elements enter
  // the page a task before its first change detection binds them, so a scan in between reads the
  // toolbar's buttons and switch with no text. A bound attribute of each view is set in the same
  // pass as its texts, so its presence means the view is drawn.
  await expect(page.locator('tm-studio-preview [role="toolbar"]')).toHaveAttribute(
    'aria-label',
    /\S/,
  );
  await expect(page.locator('tm-studio-definition [data-section="general"]')).toHaveAttribute(
    'aria-labelledby',
    /\S/,
  );
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(
    `report pages under axe, ${theme}`,
    { tag: theme === 'dark' ? '@nightly' : [] },
    () => {
      test.use({ colorScheme: theme });
      // Each page's chunks load on its first visit, which the worker's install would hold.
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
        // The strip sits on the output's centre in the project's direction, right to left too.
        const strip = (await reportHost(page).locator('.tm-report-host__slow').boundingBox())!;
        const output = (await reportHost(page).locator('.tm-report-host__output').boundingBox())!;
        expect(
          Math.abs(strip.x + strip.width / 2 - (output.x + output.width / 2)),
        ).toBeLessThanOrEqual(1);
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
            formatVersion: 2,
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
            formatVersion: 2,
            chart: {
              type: 'column',
              dimensions: [{ expr: 'Center.Name1' }],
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
        await studioDrawn(page);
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

      test("the report page's muted text reads at AA contrast", async ({ page, lang }) => {
        // The seeded pivot's page shows both muted texts: the footer's time and the Year's "Default" tag.
        const id = await reportId(page, client, SALES_BY_CENTER);
        await page.goto(`/1/reports/${id}`);
        await reportSettled(page);
        await expect(reportHost(page).locator(FOOTER_TIME)).toBeVisible();
        await expect(page.locator(`main ${PARAMETER_DEFAULT}`).first()).toBeVisible();

        const found = (await violations(page)).filter(
          (violation) => violation.id === 'color-contrast',
        );
        expect(found, `contrast in ${lang}`).toEqual([]);
      });

      test("the studio's dark panel reads at AA contrast in either theme", async ({
        page,
        lang,
      }) => {
        await openStudio(page, 'acme.SalesInvoiceLine');
        await studioDrawn(page);
        await expect(page.locator(STUDIO_PANELS).first()).toBeVisible();

        const found = (await violations(page)).filter(
          (violation) => violation.id === 'color-contrast',
        );
        expect(found, `contrast in ${lang}`).toEqual([]);
      });
    },
  );
}
