// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, tmBootFacts, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { customerId } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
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
  recordRuns,
  recordTelemetry,
  reportHost,
  reportId,
  reportSettled,
  saveReport,
  sentTelemetry,
  tabTo,
} from '../support/reports';
import { launcherField } from '../support/shell';

// The report page from the keyboard alone (spec 0034 §6.4, §15's WCAG row):
// the launcher opens a report; the parameter bar takes every parameter type
// from its keys (an entity, a number, a date, a date and time, an instant,
// Yes or No, a month, a weekday, a choice, a text and a Guid); Enter on a
// pivot's value cell, a summary's cell and a chart's table-view cell drills,
// and Back returns to the report; the page's actions export and share from
// Enter. Each control is reached with Tab, so one out of the tab order fails
// the flow; focus moves only where a key sends it: a run never moves it. The
// user's preference writes are held, so the arguments a run remembers stay
// on the device and never reach the shared administrator.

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
 * The user's display zone in tenant 1 as the page holds it: their own
 * preference, else the tenant's. A flow of another spec may move the
 * administrator's preference while it runs, so the zone is read, not
 * assumed.
 *
 * @param page - A page of tenant 1, signed in.
 * @returns The zone's name, such as `UTC` or `Asia/Dubai`.
 */
async function displayZone(page: Page): Promise<string> {
  const { sub } = await tmBootFacts(page);
  const zone = await page.evaluate(
    (partition) =>
      new Promise<string | null>((resolve) => {
        // The client store's documents, by partition and name; a name carries its format version.
        const request = indexedDB.open('tm-app');
        request.onupgradeneeded = () => request.transaction?.abort();
        request.onerror = () => resolve(null);
        request.onsuccess = () => {
          const db = request.result;
          const docs: Record<string, unknown> = {};
          const cursor = db.transaction('docs', 'readonly').objectStore('docs').openCursor();
          cursor.onsuccess = () => {
            const at = cursor.result;
            if (at !== null) {
              const [part, name] = at.key as [string, string];
              if (part === partition) {
                docs[name.replace(/@\d+$/, '')] = (at.value as { readonly data?: unknown }).data;
              }
              at.continue();
              return;
            }
            db.close();
            const me = docs['me'] as
              { readonly user?: { readonly preferredTimeZone?: string | null } } | undefined;
            const settings = docs['settings'] as { readonly timeZone?: string } | undefined;
            resolve(me?.user?.preferredTimeZone ?? settings?.timeZone ?? null);
          };
          cursor.onerror = () => {
            db.close();
            resolve(null);
          };
        };
      }),
    `u:${sub}/t1`,
  );
  expect(zone, 'the display zone is stored').not.toBeNull();
  return zone!;
}

/**
 * The first instant of a day in a zone, written in UTC as the instant
 * parameter writes it, such as `2026-01-14T20:00:00+00:00` for Asia/Dubai.
 *
 * @param day - The day, `yyyy-MM-dd`.
 * @param zone - The zone's name.
 * @returns The instant.
 */
function startOfDay(day: string, zone: string): string {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  // The zone's offset at an instant: its wall time there, read as UTC, less the instant.
  const offset = (at: number): number => {
    const part = Object.fromEntries(
      format.formatToParts(at).map((each) => [each.type, Number(each.value)]),
    );
    return (
      Date.UTC(
        part['year']!,
        part['month']! - 1,
        part['day'],
        part['hour'],
        part['minute'],
        part['second'],
      ) - at
    );
  };
  // The day's midnight read as UTC, moved by the zone's offset there, then by the offset at the
  // moved instant, which settles a day whose offset changes overnight.
  const midnight = Date.parse(`${day}T00:00:00Z`);
  const at = midnight - offset(midnight - offset(midnight));
  return new Date(at).toISOString().replace(/\.000Z$/, '+00:00');
}

/**
 * Presses a key until the focused element matches a selector. A grid moves
 * its focus a render after the key, so each step waits briefly for the
 * match before it presses again.
 *
 * @param page - The page.
 * @param key - The key.
 * @param selector - What the focused element must match.
 */
async function pressUntil(page: Page, key: string, selector: string): Promise<void> {
  const reached = (): Promise<boolean> =>
    page
      .waitForFunction((selector) => document.activeElement?.matches(selector) ?? false, selector, {
        timeout: 500,
      })
      .then(
        () => true,
        () => false,
      );
  for (let step = 0; step < 20; step++) {
    if (await reached()) {
      return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`${key} never reached ${selector}`);
}

/**
 * Tabs into a grid, onto its one tab stop (the grid itself or its active
 * cell), and moves to its first corner.
 *
 * @param page - The page.
 * @param grid - The grid's selector.
 */
async function enterGrid(page: Page, grid: string): Promise<void> {
  await tabTo(page, `${grid}[tabindex="0"], ${grid} [tabindex="0"]`);
  await page.keyboard.press('ControlOrMeta+Home');
}

/**
 * Tabs to a page action and activates it with Enter.
 *
 * @param page - The page.
 * @param id - The action's id.
 */
async function enterAction(page: Page, id: string): Promise<void> {
  await tabTo(page, `main [data-tm-action="${id}"]`);
  await expect(pageAction(page, id)).toBeFocused();
  await page.keyboard.press('Enter');
}

/**
 * Tabs to a select parameter, opens it with Enter, and commits the option at
 * a place in its list with the arrows and Enter: the place, not the label,
 * so it reads the same in each language.
 *
 * @param page - The page.
 * @param key - The parameter's key.
 * @param place - The option's place, 0 for the first.
 */
async function selectByKeys(page: Page, key: string, place: number): Promise<void> {
  await tabTo(page, `main tm-report-parameter-field[data-key="${key}"] [role="combobox"]`);
  await page.keyboard.press('Enter');
  const listbox = page.getByRole('listbox');
  await expect(listbox).toBeVisible();
  await page.keyboard.press('Home');
  for (let step = 0; step < place; step++) {
    await page.keyboard.press('ArrowDown');
  }
  await page.keyboard.press('Enter');
  await expect(listbox).toBeHidden();
}

/**
 * Tabs to a typed parameter's input, types a value over it, and commits it
 * with Enter.
 *
 * @param page - The page.
 * @param key - The parameter's key.
 * @param value - The text.
 */
async function typeByKeys(page: Page, key: string, value: string): Promise<void> {
  await tabTo(page, `main tm-report-parameter-field[data-key="${key}"] input`);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(value);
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
    await holdUserWrites(page.context());
  });

  test.afterEach(async ({ page }) => {
    await deleteReports(page, client, saved);
    await releaseUserWrites(page);
  });

  test('the launcher opens a report, and its date and entity parameters are set from their keys', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    const noor = await customerId(page, client, 'C-001');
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

    // --- The date: Tab reaches it; typed, then Enter commits it and runs ---
    const asOf = parameterInput(page, 'AsOf');
    await typeByKeys(page, 'AsOf', '15/01/2026');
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
    await expect.poll(() => runs.at(-1)).toMatchObject({ asOf: '2026-01-15', customer: noor });
    await expect(page).toHaveURL(new RegExp(`[?&]p[.]Customer=${noor}(?:$|&)`));
    await reportSettled(page);
  });

  test('a number parameter is set from its keys', async ({ page }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await tabTo(page, 'main tm-report-parameter-field[data-key="Year"] input');

    // The number and text parameters' inputs return false from their key
    // handler for every key but Enter, which Angular takes as
    // preventDefault: no typed character, Backspace or caret move reaches
    // the input. A known gap, pinned from its first refused key so its fix shows.
    test.fail(true, 'A number or text parameter refuses every key but Enter.');
    const year = new Date().getFullYear();
    for (const value of [year - 1, year]) {
      await typeByKeys(page, 'Year', String(value));
      await expect(page).toHaveURL(new RegExp(`[?&]p[.]Year=${value}(?:$|&)`));
      await reportSettled(page);
    }
  });

  test('Tab moves on from a number parameter', async ({ page }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await tabTo(page, 'main tm-report-parameter-field[data-key="Year"] input');

    // The same key handler refuses Tab too: focus stays in the number field, so a keyboard user
    // can reach nothing after it, the output included (WCAG 2.1.2). Pinned from the Tab press so
    // its fix shows.
    test.fail(true, 'A number or text parameter refuses Tab, which traps the focus.');
    await page.keyboard.press('Tab');
    await expect(parameterInput(page, 'Year')).not.toBeFocused();
  });

  test('a choice, Yes or No, a month, a weekday and the dates are set from their keys', async ({
    page,
  }) => {
    // One optional parameter of each remaining type; the filter uses each, so the page shows each.
    const id = await saveReport(page, client, {
      title: freshTitle('Keyboard parameters'),
      root: 'acme.SalesInvoiceLine',
      kind: 'List',
      document: {
        formatVersion: 1,
        parameters: [
          { key: 'Posted', type: 'Bool' },
          { key: 'Month', type: 'Numeric', display: 'monthName' },
          { key: 'Day', type: 'Numeric', display: 'weekdayName' },
          {
            key: 'Region',
            type: 'String',
            display: 'enum',
            format: { choices: [{ value: 'East' }, { value: 'West' }] },
          },
          { key: 'Since', type: 'DateTime' },
          { key: 'At', type: 'DateTimeOffset' },
        ],
        filter: [
          'Invoice.IsPosted = @Posted',
          'month(Invoice.PostingDate) = @Month',
          'weekday(Invoice.PostingDate) = @Day',
          'Description = @Region',
          "cast(Invoice.PostingDate, 'datetime') >= @Since",
          'Invoice.CreatedAt >= @At',
        ].join(' and '),
        list: { columns: [{ expr: 'Id' }] },
      },
    });
    saved.push(id);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);

    // --- The selects, each from Tab, Enter, the arrows and Enter; an optional one lists Any first ---
    for (const [key, place, text] of [
      ['Posted', 1, 'true'],
      ['Month', 3, '3'],
      ['Day', 1, '1'],
      ['Region', 2, 'West'],
    ] as const) {
      await selectByKeys(page, key, place);
      await expect(page).toHaveURL(new RegExp(`[?&]p[.]${key}=${text}(?:$|&)`));
      await reportSettled(page);
    }

    // --- The date and time: the day at midnight ---
    await typeByKeys(page, 'Since', '15/01/2026');
    await expect(page).toHaveURL(/[?&]p[.]Since=2026-01-15T00(?::|%3A)00(?::|%3A)00(?:$|&)/);
    await reportSettled(page);

    // --- The instant: the day's first instant in the display zone, exactly, written in UTC ---
    const at = startOfDay('2026-01-15', await displayZone(page));
    await typeByKeys(page, 'At', '15/01/2026');
    // The address may escape the colons and the plus.
    const written = at.replaceAll(':', '(?::|%3A)').replace('+', '(?:%2B|\\+)');
    await expect(page).toHaveURL(new RegExp(`[?&]p[.]At=${written}(?:$|&)`));
    await reportSettled(page);
  });

  test('a text and a Guid parameter are set from their keys', async ({ page }) => {
    const id = await saveReport(page, client, {
      title: freshTitle('Keyboard text'),
      root: 'acme.SalesInvoiceLine',
      kind: 'List',
      document: {
        formatVersion: 1,
        parameters: [
          { key: 'Note', type: 'String' },
          { key: 'Ref', type: 'Guid' },
        ],
        filter: "Description = @Note and Description = cast(@Ref, 'string')",
        list: { columns: [{ expr: 'Id' }] },
      },
    });
    saved.push(id);
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';

    // --- The document, its two fields and both values hold: from the address, the run takes them ---
    const runs = await recordRuns(page.context());
    await page.goto(`/1/reports/${id}?p.Note=East&p.Ref=${guid}`);
    await reportSettled(page);
    await expect(parameterInput(page, 'Note')).toHaveValue('East');
    await expect(parameterInput(page, 'Ref')).toHaveValue(guid);
    await expect.poll(() => runs.at(-1)?.['arguments']).toEqual({ Note: 'East', Ref: guid });
    await expect(reportHost(page)).toHaveAttribute('data-status', 'ready');

    // --- Unset, the keys reach the first field ---
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(parameterInput(page, 'Note')).toHaveValue('');
    await expect(parameterInput(page, 'Ref')).toHaveValue('');
    await tabTo(page, 'main tm-report-parameter-field[data-key="Note"] input');

    // The text and Guid inputs share the number's key handler, which refuses every key but
    // Enter. The same known gap, pinned from its first refused key so its fix shows.
    test.fail(true, 'A number or text parameter refuses every key but Enter.');
    await typeByKeys(page, 'Note', 'East');
    await expect(page).toHaveURL(/[?&]p[.]Note=East(?:$|&)/);
    await reportSettled(page);
    await typeByKeys(page, 'Ref', guid);
    await expect(page).toHaveURL(new RegExp(`[?&]p[.]Ref=${guid}(?:$|&)`));
  });

  test("Enter on a pivot's value cell drills, and Back returns to its row", async ({
    page,
    lang,
  }) => {
    // The seeded pivot's rows and measures without its Year: a number field swallows Tab (the
    // test below), so on the seeded page no key reaches the pivot past it.
    const id = await saveReport(page, client, {
      title: freshTitle('Keyboard pivot'),
      root: 'acme.SalesInvoiceLine',
      kind: 'Pivot',
      document: {
        formatVersion: 1,
        pivot: {
          rows: [{ path: 'Center', expand: false, attributes: [{ path: 'Center.Code' }] }],
          columns: [{ expr: 'quarter(Invoice.PostingDate)' }],
          measures: [{ expr: 'sum(Amount)' }, { expr: 'count()' }],
          rowTotals: true,
          columnTotals: true,
        },
      },
    });
    saved.push(id);
    const sent = await recordTelemetry(page.context());
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();

    // --- Tab into the pivot; the arrows reach the first row's first value cell; Enter drills ---
    await enterGrid(page, 'main tm-report-host [role="treegrid"]');
    // Mod+Home has landed on the corner before the arrows start.
    await expect(pivotGrid(page).locator('thead th').first()).toBeFocused();
    await pressUntil(page, 'ArrowDown', 'tbody [role="rowheader"]');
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
    // The restore is reported, with whether the result it shows is stale.
    const restored = await sentTelemetry(page, sent, 'tm.report.restored');
    expect(restored.at(-1)!.properties).toMatchObject({ stale: expect.any(Boolean) });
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
    await enterGrid(page, 'main tm-report-host tm-report-table [role="grid"]');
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
    await enterGrid(page, 'main tm-report-host tm-chart [role="grid"]');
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
    await expect(dialog.locator('tm-sharing-picker input').first()).toBeVisible();
    await tabTo(page, 'tm-share-dialog tm-sharing-picker input');
    await page.keyboard.type('sales');
    await expect(page.getByRole('option').filter({ hasText: /sales/i }).first()).toBeVisible();
    // The first match is active as the list opens.
    await page.keyboard.press('Enter');
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    const save = dialog.locator('[data-tm-save]');
    await tabTo(page, 'tm-share-dialog [data-tm-save]');
    await page.keyboard.press('Enter');
    await expect(save).toBeDisabled();
    // Save is disabled once saved, which takes it out of the tab order: Shift+Tab finds Cancel.
    await tabTo(page, 'tm-share-dialog [data-tm-cancel]', 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
  });
});
