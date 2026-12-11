// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  CREDIT_EXPOSURE_PATH,
  CREDIT_EXPOSURE_RUN,
  REPORT_TEXT,
  SALES_BY_CENTER,
  clientHeader,
  deleteReports,
  freshTitle,
  pageAction,
  pivotGrid,
  reportHost,
  reportId,
  recordRuns,
  reportSettled,
  saveReport,
} from '../support/reports';
import { launcherField } from '../support/shell';

// The report page from the keyboard alone (spec 0034 §6.4, §15's WCAG row):
// the launcher opens a report; the parameter bar takes a date, an entity
// and a number from their keys; Enter on a pivot's value cell, a summary's
// cell and a chart's table-view cell drills, and Back returns to the
// report; the page's actions export and share from Enter. Focus moves only
// where a key sends it: a run never moves it.

/** The drill-through list of the invoice lines. */
const DRILLED = /\/1\/list\/sales-invoice-lines#d=/;

/**
 * A parameter's input, by its key.
 *
 * @param page - The page.
 * @param key - The parameter's key.
 * @returns The input.
 */
function parameterInput(page: Page, key: string): Locator {
  return page.locator(`main tm-report-parameter-field[data-key="${key}"] input`).first();
}

/**
 * Presses a key until the focused element matches a selector.
 *
 * @param page - The page.
 * @param key - The key.
 * @param selector - What the focused element must match.
 */
async function pressUntil(page: Page, key: string, selector: string): Promise<void> {
  for (let step = 0; step < 20; step++) {
    if (
      await page.evaluate(
        (selector) => document.activeElement?.matches(selector) ?? false,
        selector,
      )
    ) {
      return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`${key} never reached ${selector}`);
}

/**
 * Focuses what the Tab key reaches in a grid, the grid itself or its active
 * cell, and moves to its first corner.
 *
 * @param page - The page.
 * @param grid - The grid.
 */
async function enterGrid(page: Page, grid: Locator): Promise<void> {
  await grid.evaluate((element) => {
    const stop = element.matches('[tabindex="0"]')
      ? element
      : element.querySelector('[tabindex="0"]');
    (stop as HTMLElement | null)?.focus();
  });
  await page.keyboard.press('ControlOrMeta+Home');
}

/**
 * Focuses a page action and activates it with Enter.
 *
 * @param page - The page.
 * @param id - The action's id.
 */
async function enterAction(page: Page, id: string): Promise<void> {
  const action = pageAction(page, id);
  await action.focus();
  await expect(action).toBeFocused();
  await page.keyboard.press('Enter');
}

test.describe('report keyboard', () => {
  let client = '';
  let saved: number[] = [];

  test.beforeEach(async ({ page, cast }) => {
    saved = [];
    await signInAs(page, cast.admin);
    // Warm, so the shell's files come from the service worker; a cold chunk fetch can abort.
    await warmUp(page, '/1');
    client = await clientHeader(page);
  });

  test.afterEach(async ({ page }) => {
    await deleteReports(page, client, saved);
  });

  test('the launcher opens a report, and its date and entity parameters are set from their keys', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    // The credit exposure report runs through its own endpoint, its arguments in its body.
    const runs = await recordRuns(page.context(), CREDIT_EXPOSURE_RUN);

    // --- The launcher: Mod+K, the title, Enter ---
    await page.goto('/1');
    await expect(page.locator('main h1')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('ControlOrMeta+K');
    await expect(launcherField(page)).toBeFocused();
    await page.keyboard.type(text.creditExposure);
    const report = page
      .getByRole('listbox')
      .getByRole('option', { name: text.creditExposure })
      .first();
    await expect(report).toBeVisible({ timeout: 15_000 });
    // The first result is active as the list opens. Arabic's credit review page lists the report's
    // title among its synonyms and comes first, so the arrows move to the report.
    for (
      let step = 0;
      step < 10 && (await report.getAttribute('aria-selected')) !== 'true';
      step++
    ) {
      await page.keyboard.press('ArrowDown');
    }
    await expect(report).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`${CREDIT_EXPOSURE_PATH}(?:$|[?#])`));
    await reportSettled(page);

    // --- The date: typed, then Enter commits it and runs ---
    const asOf = parameterInput(page, 'AsOf');
    await asOf.click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('15/01/2026');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/[?&]p[.]AsOf=2026-01-15(?:$|&)/);
    await expect.poll(() => runs.at(-1)).toMatchObject({ asOf: '2026-01-15' });
    await reportSettled(page);
    // The run kept the focus where the key left it.
    await expect(asOf).toBeFocused();

    // --- The entity: Tab reaches it; a typed name and Enter pick a customer ---
    await page.keyboard.press('Tab');
    const customer = parameterInput(page, 'Customer');
    await expect(customer).toBeFocused();
    // The name is typed in English; the options read in the user's language, by code first.
    await page.keyboard.type('Al Noor');
    await expect(page.getByRole('option').filter({ hasText: 'C-001' }).first()).toBeVisible();
    // The first match is active as the list opens; the arrows would pass it to the list's footer.
    await page.keyboard.press('Enter');
    await expect.poll(() => runs.at(-1)).toMatchObject({ asOf: '2026-01-15', customer: 1000 });
    await expect(page).toHaveURL(/[?&]p[.]Customer=1000(?:$|&)/);
    await reportSettled(page);
  });

  test('a number parameter is set from its keys', async ({ page }) => {
    // The number and text parameters' inputs return false from their key
    // handler for every key but Enter, which Angular takes as
    // preventDefault: no typed character, Backspace or caret move reaches
    // the input. A known gap, pinned as it stands so its fix shows.
    test.fail(true, 'A number or text parameter refuses every key but Enter.');
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    const year = new Date().getFullYear();
    const field = parameterInput(page, 'Year');
    for (const value of [year - 1, year]) {
      await field.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.type(String(value));
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(new RegExp(`[?&]p[.]Year=${value}(?:$|&)`));
      await reportSettled(page);
    }
  });

  test("Enter on a pivot's value cell drills, and Back returns to its row", async ({
    page,
    lang,
  }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();

    // --- From the first row's header, the arrows reach its first value cell; Enter drills ---
    await pivotGrid(page).locator('tbody tr').first().getByRole('rowheader').focus();
    await pressUntil(page, lang === 'ar' ? 'ArrowLeft' : 'ArrowRight', 'td.tm-pivot__value');
    const cell = page.locator('*:focus');
    const at = { row: await cell.getAttribute('data-r') };
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(DRILLED);

    // --- Back: the report again, its active row restored ---
    await page.goBack();
    await reportSettled(page);
    await expect(pivotGrid(page).locator('tbody [tabindex="0"]')).toHaveAttribute(
      'data-r',
      at.row!,
    );
  });

  test("Enter on a summary's cell and on a chart's table-view cell drills", async ({ page }) => {
    const summary = await saveReport(page, client, {
      title: freshTitle('Keyboard summary'),
      root: 'acme.SalesInvoiceLine',
      kind: 'Summary',
      document: {
        formatVersion: 1,
        summary: { columns: [{ expr: 'Center.Name' }, { expr: 'sum(Amount)' }] },
      },
    });
    const chart = await saveReport(page, client, {
      title: freshTitle('Keyboard chart'),
      root: 'acme.SalesInvoiceLine',
      kind: 'Chart',
      document: {
        formatVersion: 1,
        chart: {
          type: 'bar',
          dimensions: [{ expr: 'Center.Name' }],
          measure: { expr: 'sum(Amount)' },
        },
      },
    });
    saved.push(summary, chart);

    // --- The summary: its first row's amount, then Enter ---
    await page.goto(`/1/reports/${summary}`);
    await reportSettled(page);
    await enterGrid(page, reportHost(page).locator('tm-report-table').getByRole('grid'));
    await pressUntil(page, 'ArrowDown', '[role="gridcell"], [role="gridcell"] *');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(DRILLED);

    // --- The chart: its table view from the keyboard, its first row's amount, then Enter ---
    await page.goto(`/1/reports/${chart}`);
    await reportSettled(page);
    await enterAction(page, 'report.toggle-table');
    const grid = reportHost(page).locator('tm-chart').getByRole('grid');
    await expect(grid).toBeVisible();
    await enterGrid(page, grid);
    await pressUntil(page, 'ArrowDown', '[role="gridcell"], [role="gridcell"] *');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(DRILLED);
  });

  test('the page exports and shares from Enter', async ({ page }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    const report = await saveReport(page, client, {
      title: freshTitle('Keyboard share'),
      root: 'acme.SalesInvoiceLine',
      kind: 'List',
      document: { formatVersion: 1, list: { columns: [{ expr: 'Id' }] } },
    });
    saved.push(report);

    // --- Export: Enter on the action downloads the workbook ---
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    const download = page.waitForEvent('download');
    await enterAction(page, 'report.export');
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);

    // --- Share: Enter opens the dialog; a typed name and Enter add a person; Save takes Enter ---
    await page.goto(`/1/reports/${report}`);
    await reportSettled(page);
    await enterAction(page, 'report.share');
    const dialog = page.locator('tm-share-dialog');
    const picker = dialog.locator('tm-sharing-picker input').first();
    await picker.focus();
    await page.keyboard.type('sales');
    await expect(page.getByRole('option').filter({ hasText: /sales/i }).first()).toBeVisible();
    // The first match is active as the list opens.
    await page.keyboard.press('Enter');
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    const save = dialog.locator('[data-tm-save]');
    await save.focus();
    await page.keyboard.press('Enter');
    await expect(save).toBeDisabled();
    await dialog.locator('[data-tm-cancel]').focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  });
});
