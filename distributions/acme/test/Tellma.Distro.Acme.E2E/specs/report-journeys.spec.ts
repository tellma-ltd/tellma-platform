// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, expect, test } from '../support/acme';
import { customerId } from '../support/details';
import {
  CREDIT_EXPOSURE_PATH,
  EMPTY_YEAR,
  REPORT_TEXT,
  SALES_BY_CENTER,
  type SavedReport,
  addThroughMenu,
  chooseMenuItem,
  clientHeader,
  deleteReports,
  expandAllRows,
  STUDIO_DRAG_VIEWPORT,
  dragField,
  fieldRow,
  freshTitle,
  leafRows,
  openStudio,
  pageAction,
  pivotGrid,
  previewHost,
  queryRows,
  readNumber,
  recordTelemetry,
  reportHost,
  reportId,
  recordRuns,
  reportSettled,
  saveReport,
  sentTelemetry,
  studioItems,
  switchKind,
  tableRows,
} from '../support/reports';
import { launcherField } from '../support/shell';

// The Acme journeys of spec 0034 §15, over the real server: the credit
// exposure report opens from the launcher, where Acme's patch places it,
// and the seeded pivot opens from the reports page; a parameter changes the
// run; a pivot's leaf cell drills to the list of the rows behind it, whose
// amounts sum to the cell; a list of more rows than a page holds keeps its
// way back to the report after a step to its next page and a reload;
// a summary over Sales invoice lines is built and
// saved in the studio, which stays open, and its row drills to the lines,
// one of which opens on its invoice (`?child=`), and Back returns; each
// kind exports a workbook; a report is shared with a user; and a pivot is
// built by dragging a field and by the keyboard's "Add to" menu, then
// saved. The Customer details page's card runs the inline report bound to
// the customer, and a user who may not read the invoice lines sees no card.
// Each flow checks the telemetry its steps send (§15's table). The flows
// sign in as the administrator, who holds the credit exposure report's
// securable and may create reports; the reports they save carry a fresh
// title and are deleted when they end. Other flows post invoices on the same
// database, so a flow asserts what it reads or sets, never what the seed
// alone would show.

/** The stored reports a flow saved, deleted when it ends. */
let saved: number[] = [];

/** The `Tellma-Client` header the app sends, which the flows' own calls repeat. */
let client = '';

/**
 * The filter a drill-through list sent with its first query.
 *
 * @param page - The page, about to open the list.
 * @returns The filters, once the list's query was sent.
 */
function drillFilters(page: Page): Promise<readonly string[]> {
  return page
    .waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        /\/1\/api\/web\/sales-invoice-lines\/query$/.test(request.url()),
    )
    .then(
      (request) => (JSON.parse(request.postData() ?? '{}') as { filters?: string[] }).filters ?? [],
    );
}

/**
 * How many customers have posted, open invoices up to today: the rows the
 * credit exposure report sums, one per customer, read with its own filter.
 *
 * @param page - A page of the app, signed in.
 * @returns The customers' count.
 */
async function exposedCustomers(page: Page): Promise<number> {
  const rows = await queryRows(page, client, 'sales-invoice-lines', 'Invoice.CustomerId', [
    'Invoice.IsClosed = false and Invoice.IsPosted = true and Invoice.PostingDate <= today()',
  ]);
  return new Set(rows.map((row) => row[0])).size;
}

/**
 * Saves the studio's report with its Save, and waits for the edit studio of
 * the saved report.
 *
 * @param page - The page.
 * @returns The saved report's id.
 */
async function saveInStudio(page: Page): Promise<number> {
  await page.locator('main [data-tm-action="details.save"]').click();
  await expect(page).toHaveURL(/\/1\/reports\/\d+\/studio(?:$|[?#])/);
  const id = Number(/\/reports\/(\d+)\/studio/.exec(page.url())![1]);
  saved.push(id);
  return id;
}

/** The page's record of what each press in the share dialog's people picker met. */
interface PickerProbeWindow {
  /** What the last click met, on one line: whether the listbox's handler could commit, and the grant rows after. */
  tmPickerVerdict?: string;
  /** Every press's lines, oldest first. */
  tmPickerProbe?: string[];
}

/**
 * Starts recording what each press in the share dialog's people picker
 * meets, for a failure to report: a pick that adds no grant row is rare and
 * only seen on a CI runner. The listbox's click handler commits the option
 * that is active when the click arrives, and only when the click lands on an
 * enabled option inside the listbox. So each press records, at the
 * pointerdown and as the click starts (both before the page's own handlers),
 * the option under the pointer, whether it is enabled, which option the
 * page renders as active, and whether the press is inside the listbox; then,
 * once the click has passed every handler, whether it got there at all, and
 * the grant rows and the picker's popup state the handlers left, and the
 * grant rows again a frame later.
 *
 * The active option is read from the rendered `data-active`, which follows
 * the handler's own active state only after the next render. So each line
 * also carries the frame it ran in (a count of animation frames since the
 * probe started) and the event's time: a click in the same frame as its
 * pointerdown read a render that may predate the press, so its rendered
 * active option is not the one the handler saw.
 *
 * @param page - The page, with the share dialog open.
 */
async function recordPickerPresses(page: Page): Promise<void> {
  await page.evaluate(() => {
    const probe: string[] = [];
    const record = window as PickerProbeWindow;
    record.tmPickerProbe = probe;
    // --- The frame count: one more each animation frame, so a line says which render it read ---
    let frame = 0;
    let downFrame: number | null = null;
    const tick = (): void => {
      frame++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const when = (event: Event): string => `frame ${frame} at ${event.timeStamp.toFixed(1)} ms`;
    // --- The parts a line names: an option by its id and text, the rendered active one, the grant rows ---
    const optionOf = (target: EventTarget | null): Element | null =>
      target instanceof Element ? target.closest('[ngOption], [role="option"]') : null;
    const describe = (option: Element | null): string =>
      option === null
        ? 'none'
        : `${option.id || '?'} "${(option.textContent ?? '').trim().slice(0, 24)}" ` +
          `rendered-active=${option.getAttribute('data-active')} disabled=${option.getAttribute('aria-disabled')}`;
    const renderedActive = (): string => {
      const options = [...document.querySelectorAll('tm-share-dialog [role="option"]')];
      const on = options.filter((option) => option.getAttribute('data-active') === 'true');
      return `${on.map((option) => option.id || '?').join(',') || 'none'} of ${options.length}`;
    };
    const grants = (): string => {
      const rows = [
        ...document.querySelectorAll('tm-share-dialog [data-tm-people] [data-tm-grant]'),
      ];
      return `${rows.length} [${rows.map((row) => row.getAttribute('data-id')).join(',')}]`;
    };
    const expanded = (): string | null =>
      document
        .querySelector('tm-share-dialog tm-sharing-picker input')
        ?.getAttribute('aria-expanded') ?? null;
    const inListbox = (event: Event): boolean =>
      event
        .composedPath()
        .some((node) => node instanceof Element && node.matches('[ngListbox], [role="listbox"]'));
    // --- Before the page's handlers: what the press landed on ---
    window.addEventListener(
      'pointerdown',
      (event) => {
        downFrame = frame;
        const listbox = inListbox(event);
        probe.push(
          `down ${when(event)} on ${describe(optionOf(event.target))}; ` +
            `rendered active ${renderedActive()}; in listbox ${listbox}`,
        );
      },
      { capture: true },
    );
    window.addEventListener(
      'click',
      (event) => {
        const option = optionOf(event.target);
        // The listbox's handler commits only a click inside it on an enabled option, and then
        // the option active at that moment. In the pointerdown's own frame, the rendered
        // active option may not show that yet.
        const commits =
          inListbox(event) && option !== null && option.getAttribute('aria-disabled') !== 'true';
        const frames = downFrame === null ? 'no down' : `${frame - downFrame} frames after down`;
        record.tmPickerVerdict =
          `handler ${commits ? 'commits' : 'skips'}; ${frames}; rendered active ${renderedActive()}, ` +
          `on ${option?.id || 'no option'} (${option?.getAttribute('data-active') ?? '-'})`;
        probe.push(
          `click ${when(event)} on ${describe(option)}; ` +
            `rendered active ${renderedActive()}; grants ${grants()}`,
        );
      },
      { capture: true },
    );
    // --- After them: the click got through, and what it left ---
    window.addEventListener('click', () => {
      record.tmPickerVerdict += `; through, grants ${grants()}`;
      probe.push(
        `click done; grants ${grants()}; expanded ${expanded()}; rendered active ${renderedActive()}`,
      );
      // The grant row renders after the handlers, so read the list again a frame later.
      requestAnimationFrame(() =>
        setTimeout(() => {
          record.tmPickerVerdict += `; a frame on ${grants()}`;
          probe.push(`a frame on: grants ${grants()}`);
        }, 0),
      );
    });
  });
}

/**
 * The record {@link recordPickerPresses} kept: the last click's verdict on
 * the first line, then one line a press event, then the grant rows now.
 *
 * @param page - The page.
 * @returns The record, or what stopped the read.
 */
async function pickerPresses(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const record = window as PickerProbeWindow;
      const rows = document.querySelectorAll('tm-share-dialog [data-tm-people] [data-tm-grant]');
      return [
        record.tmPickerVerdict ?? 'no click reached the page',
        ...(record.tmPickerProbe ?? []),
        `now: grants ${rows.length}`,
      ].join('\n');
    })
    .catch((error: unknown) => `unreadable: ${String(error)}`);
}

test.describe('report journeys', () => {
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

  test('the credit exposure report opens from the launcher, and the seeded pivot from the reports page', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    const sent = await recordTelemetry(page.context());
    // Another flow may post an invoice in this tenant meanwhile, and none unposts, closes or
    // deletes one here, so the open run's customers lie between the counts read before and after it.
    const before = await exposedCustomers(page);

    // --- The launcher finds the coded report Acme's patch places, and Enter opens it ---
    await page.goto('/1');
    await expect(page.locator('main h1')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('ControlOrMeta+K');
    await expect(launcherField(page)).toBeFocused();
    await page.keyboard.type(text.creditExposure);
    // The launcher's panel and its reports' bucket load on first use.
    await expect(
      page.getByRole('listbox').getByRole('option', { name: text.creditExposure }).first(),
    ).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole('listbox')
      .getByRole('option', { name: text.creditExposure })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`${CREDIT_EXPOSURE_PATH}(?:$|[?#])`));
    // The coded report's page is a lazy chunk, which this first visit loads.
    await expect(page.locator('main h1')).toHaveText(text.creditExposure, { timeout: 15_000 });
    await reportSettled(page);

    // --- Its run lists a row per customer with posted, open invoices up to today ---
    const after = await exposedCustomers(page);
    const shown = await tableRows(reportHost(page)).count();
    expect(shown).toBeGreaterThanOrEqual(before);
    expect(shown).toBeLessThanOrEqual(after);
    if (shown === 0) {
      await expect(reportHost(page).locator('tm-empty-state[data-state="no-data"]')).toHaveText(
        text.noData,
      );
    }
    const opened = await sentTelemetry(page, sent, 'tm.report.run');
    expect(opened.at(-1)!.properties).toMatchObject({
      source: 'coded',
      trigger: 'open',
      outcome: shown === 0 ? 'empty' : 'ok',
    });

    // --- A date before every invoice: the run says there is no data ---
    const asOf = page.locator('main tm-report-parameter-field[data-key="AsOf"] input').first();
    await asOf.fill(`01/01/${EMPTY_YEAR}`);
    await asOf.press('Enter');
    await expect(page).toHaveURL(new RegExp(`[?&]p[.]AsOf=${EMPTY_YEAR}-01-01(?:$|&)`));
    await reportSettled(page);
    await expect(reportHost(page).locator('tm-empty-state[data-state="no-data"]')).toHaveText(
      text.noData,
    );

    // The coded report's runs, read before the next address unloads the page.
    const coded = await sentTelemetry(page, sent, 'tm.report.run', opened.length + 1);
    expect(coded.at(-1)!.properties).toMatchObject({
      source: 'coded',
      trigger: 'arguments',
      outcome: 'empty',
    });

    // --- The reports page lists the seeded pivot; its row opens it ---
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto('/1/reports');
    await page.locator(`main a[href="/1/reports/${id}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/1/reports/${id}(?:$|[?#])`));
    await expect(page.locator('main h1')).toHaveText(text.salesByCenter);
    await expect(pivotGrid(page)).toBeVisible();

    // --- Each open ran once, from its source: the coded report and the stored one ---
    const runs = await sentTelemetry(page, sent, 'tm.report.run', coded.length + 1);
    const opens = runs.filter((run) => run.properties['trigger'] === 'open');
    expect(opens.map((run) => run.properties['source'])).toEqual(['coded', 'stored']);
    for (const run of runs) {
      expect(run.properties).toMatchObject({ mode: 'page' });
    }
  });

  test('a parameter change runs the report again with it, and its default comes back on Reset', async ({
    page,
    lang,
  }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    const sent = await recordTelemetry(page.context());
    const runs = await recordRuns(page.context());
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();

    // --- A year without sales: the run says so, and the address carries the argument ---
    const field = page.locator('main tm-report-parameter-field input').first();
    await field.fill(String(EMPTY_YEAR));
    await field.press('Enter');
    await expect.poll(() => runs.at(-1)?.['arguments']).toEqual({ Year: EMPTY_YEAR });
    await reportSettled(page);
    await expect(reportHost(page).locator('tm-empty-state[data-state="no-data"]')).toHaveText(
      REPORT_TEXT[lang].noData,
    );
    await expect(page).toHaveURL(new RegExp(`[?&]p\\.Year=${EMPTY_YEAR}(?:$|&)`));

    // --- Reset returns the default, and the pivot ---
    await page.locator('main .tm-report-parameter-bar__reset').click();
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();
    await expect(page).not.toHaveURL(/[?&]p\.Year=/);

    const triggers = (await sentTelemetry(page, sent, 'tm.report.run')).map(
      (run) => run.properties['trigger'],
    );
    expect(triggers).toEqual(expect.arrayContaining(['open', 'arguments']));
  });

  test("a pivot's leaf cell drills to the rows behind it, whose amounts sum to the cell", async ({
    page,
  }) => {
    const id = await reportId(page, client, SALES_BY_CENTER);
    const sent = await recordTelemetry(page.context());
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expandAllRows(page);

    // --- The first leaf cell with lines, whatever the date: rows in turn, then each column's Sales and Lines ---
    let sales: Locator | null = null;
    let amount = 0;
    let count = 0;
    const leaves = leafRows(page);
    for (let row = 0, rows = await leaves.count(); sales === null && row < rows; row++) {
      const cells = leaves.nth(row).locator('td.tm-pivot__value');
      const texts = (await cells.allInnerTexts()).map((text) => text.trim());
      // A blank cell reads as 0.
      const pair = texts.findIndex((text, index) => index % 2 === 1 && readNumber(text) > 0);
      if (pair > 0) {
        sales = cells.nth(pair - 1);
        amount = readNumber(texts[pair - 1]!);
        count = readNumber(texts[pair]!);
      }
    }
    expect(sales, 'a leaf cell has lines').not.toBeNull();

    // --- The drill opens the list of its lines, under the report's filter and the cell's members ---
    const filters = drillFilters(page);
    await sales!.click();
    await expect(page).toHaveURL(/\/1\/list\/sales-invoice-lines#d=/);
    const drilled = await filters;
    // The list's data rows, its header row aside.
    await expect(
      page.locator('main tm-search-host [role="row"]:has([role="gridcell"])'),
    ).toHaveCount(count);

    // --- The rows behind it, read with the same filter, sum to the cell ---
    const rows = await queryRows(page, client, 'sales-invoice-lines', 'Amount', drilled);
    expect(rows).toHaveLength(count);
    const sum = rows.reduce((total, row) => total + Number(row[0]), 0);
    expect(Math.round(sum)).toBe(amount);

    const drills = await sentTelemetry(page, sent, 'tm.report.drill');
    expect(drills.at(-1)!.properties).toMatchObject({
      from: 'pivot',
      newTab: false,
      outcome: 'ok',
    });
  });

  test('a drill-through list keeps its way back to the report after its next page and a reload', async ({
    page,
  }) => {
    // --- A row over the active customers of the seed, more than a page of them ---
    const title = freshTitle('Customers by state');
    const id = await saveReport(page, client, {
      title,
      root: 'acme.Customer',
      kind: 'Summary',
      document: {
        formatVersion: 2,
        summary: { columns: [{ expr: 'IsActive' }, { expr: 'count()' }] },
      },
    });
    saved.push(id);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    const report = page.url();
    await tableRows(reportHost(page)).last().locator('[role="gridcell"]').last().click();
    const list = /\/1\/list\/customers(\?[^#]*)?#d=/;
    await expect(page).toHaveURL(list);
    const crumb = page.locator('main tm-search-host a[data-tm-crumb]');
    await expect(crumb).toHaveText(title);

    // --- The next page of the list, then a reload of it: the crumb still names the report and leads to it ---
    await page.locator('main tm-search-host .tm-pager__next').click();
    await expect(page).toHaveURL(/[?&]page=2(&|#)/);
    await expect(crumb).toHaveText(title);
    await page.reload();
    await expect(crumb).toHaveText(title);

    await crumb.click();
    await expect(page).toHaveURL(report);
    await reportSettled(page);

    // --- The browser's own Back steps through the list: its second page, then its first, whose crumb goes back ---
    await page.goBack();
    await expect(page).toHaveURL(/[?&]page=2(&|#)/);
    await page.goBack();
    await expect(page).toHaveURL(list);
    await expect(page).not.toHaveURL(/[?&]page=/);
    await crumb.click();
    await expect(page).toHaveURL(report);
    // It went back, so the browser's Forward returns to the list.
    await page.goForward();
    await expect(page).toHaveURL(list);
  });

  test('a summary over invoice lines is built and saved in the studio, drills a row, opens a line on its invoice, and Back returns', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    const sent = await recordTelemetry(page.context());
    await openStudio(page, 'acme.SalesInvoiceLine');

    // --- A summary of the lines' amounts by center ---
    await switchKind(page, text.kinds.Summary);
    await addThroughMenu(page, 'Center', text.addTo.columns, 'columns');
    await addThroughMenu(page, 'Amount', text.addTo.sum, 'columns');
    await page
      .locator('tm-studio-definition [data-section="general"] input')
      .first()
      .fill(freshTitle('Lines by center'));
    await expect(tableRows(previewHost(page)).first()).toBeVisible();

    // --- Save: the studio stays open on the saved report, its preview held ---
    await saveInStudio(page);
    await expect(previewHost(page).locator('tm-report-table')).toBeVisible();
    const studio = page.url();

    // --- A row drills to its lines; a line opens on its invoice, on the line ---
    const firstRow = tableRows(previewHost(page)).first();
    await firstRow.locator('[role="gridcell"]').last().click();
    await expect(page).toHaveURL(/\/1\/list\/sales-invoice-lines#d=/);
    const line = page.locator('main tm-search-host [role="row"]:has([role="gridcell"]) a').first();
    // The page takes `child` off its URL once the line shows, so the wait starts before the click.
    const opened = page.waitForURL(/\/1\/sales-invoices\/\d+\?child=/);
    await line.click();
    await opened;

    // --- Back returns to the list, then to the studio of the saved report ---
    await page.goBack();
    await expect(page).toHaveURL(/\/1\/list\/sales-invoice-lines#d=/);
    await page.goBack();
    await expect(page).toHaveURL(studio);
    await expect(studioItems(page, 'columns')).toHaveCount(2);

    // --- The studio's preview ran, and each field was added through the menu ---
    const added = await sentTelemetry(page, sent, 'tm.studio.field-added');
    expect(added.map((item) => item.properties)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ via: 'menu', target: 'columns' }),
        expect.objectContaining({ via: 'menu', target: 'sum' }),
      ]),
    );
    // The switch from the new report's list to a summary was reported, and the preview's run,
    // each kind in lower case as the run's own events spell it.
    const switched = await sentTelemetry(page, sent, 'tm.studio.kind-switched');
    expect(switched.at(-1)!.properties).toMatchObject({ from: 'list', to: 'summary' });
    const preview = (await sentTelemetry(page, sent, 'tm.studio.preview')).at(-1)!.properties;
    expect(preview).toMatchObject({ kind: 'summary', outcome: 'ok' });
  });

  test('each kind exports a workbook', async ({ page }) => {
    const sent = await recordTelemetry(page.context());
    // --- A list, a summary and a chart beside the seeded pivot ---
    const kinds: readonly SavedReport[] = [
      {
        title: freshTitle('Export list'),
        root: 'acme.SalesInvoiceLine',
        kind: 'List',
        document: { formatVersion: 2, list: { columns: [{ expr: 'Id' }, { expr: 'Amount' }] } },
      },
      {
        title: freshTitle('Export summary'),
        root: 'acme.SalesInvoiceLine',
        kind: 'Summary',
        document: {
          formatVersion: 2,
          summary: { columns: [{ expr: 'Center.Name1' }, { expr: 'sum(Amount)' }] },
        },
      },
      {
        title: freshTitle('Export chart'),
        root: 'acme.SalesInvoiceLine',
        kind: 'Chart',
        document: {
          formatVersion: 2,
          chart: {
            type: 'bar',
            dimensions: [{ expr: 'Center.Name1' }],
            measure: { expr: 'sum(Amount)' },
          },
        },
      },
    ];
    const ids = [await reportId(page, client, SALES_BY_CENTER)];
    for (const report of kinds) {
      const id = await saveReport(page, client, report);
      saved.push(id);
      ids.push(id);
    }

    // --- Each report's Export downloads a workbook ---
    for (const id of ids) {
      await page.goto(`/1/reports/${id}`);
      await reportSettled(page);
      await expect(reportHost(page)).toHaveAttribute('data-status', 'ready');
      const download = page.waitForEvent('download');
      await pageAction(page, 'report.export').click();
      const file = await download;
      expect(file.suggestedFilename()).toMatch(/\.xlsx$/);
      expect(await file.failure()).toBeNull();
      // Its telemetry, read before the next address unloads the page.
      await sentTelemetry(page, sent, 'tm.report.export', ids.indexOf(id) + 1);
    }

    // The chart, opened last, loaded its engine, cold or from the cache.
    const engine = await sentTelemetry(page, sent, 'tm.report.engine-loaded');
    expect(engine.at(-1)!.properties).toMatchObject({ cached: expect.any(Boolean) });

    const exports = await sentTelemetry(page, sent, 'tm.report.export', ids.length);
    expect(exports.map((item) => item.properties['kind']).sort()).toEqual([
      'chart',
      'list',
      'pivot',
      'summary',
    ]);
    for (const item of exports) {
      expect(item.properties).toMatchObject({ mode: 'sync', outcome: 'ok' });
    }
  });

  test('a report is shared with a user @quarantine', async ({ page }) => {
    const sent = await recordTelemetry(page.context());
    const id = await saveReport(page, client, {
      title: freshTitle('Shared lines'),
      root: 'acme.SalesInvoiceLine',
      kind: 'List',
      document: { formatVersion: 2, list: { columns: [{ expr: 'Id' }] } },
    });
    saved.push(id);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);

    // --- Share: add the sales representative, then Save ---
    await pageAction(page, 'report.share').click();
    const dialog = page.locator('tm-share-dialog');
    await expect(dialog.locator('[data-tm-people]')).toBeVisible();
    // A pick that adds no row is seen only on a CI runner: a failure says what the press met.
    // The probe goes in before the fill, so it adds no wait between the fill and the click.
    await recordPickerPresses(page);
    const picker = dialog.locator('tm-sharing-picker input').first();
    await picker.fill('sales');
    await page.getByRole('option').filter({ hasText: /sales/i }).first().click();
    try {
      await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    } catch (error) {
      const presses = await pickerPresses(page);
      await test.info().attach('picker-presses', { body: presses, contentType: 'text/plain' });
      // The record leads, so the nightly quarantine summary's one-line excerpt holds it.
      const failure = error instanceof Error ? error.message : String(error);
      throw new Error(
        `The pick added no grant row. The picker's presses:\n${presses}\n${failure}`,
        {
          cause: error,
        },
      );
    }
    // The picker's list stays open for more people; a click on the section's heading closes it.
    await dialog.locator('[data-tm-people] .tm-share-dialog__heading').click();
    await expect(page.getByRole('option')).toHaveCount(0);
    // Save keeps the dialog open, with nothing left to save; Close then closes it.
    await dialog.locator('[data-tm-save]').click();
    await expect(dialog.locator('[data-tm-save]')).toBeDisabled();
    await dialog.locator('[data-tm-cancel]').click();
    await expect(dialog).toBeHidden();

    // --- The grant is stored: the dialog, opened again, lists it ---
    await pageAction(page, 'report.share').click();
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    await dialog.locator('[data-tm-cancel]').click();
    await expect(dialog).toBeHidden();

    const shares = await sentTelemetry(page, sent, 'tm.report.share-saved');
    expect(shares.at(-1)!.properties).toMatchObject({ users: '1', roles: '0', everyone: 'false' });
  });

  test('a pivot is built by dragging a field and by the keyboard, and saved', async ({
    page,
    lang,
  }) => {
    const text = REPORT_TEXT[lang];
    const sent = await recordTelemetry(page.context());
    await page.setViewportSize(STUDIO_DRAG_VIEWPORT);
    await openStudio(page, 'acme.SalesInvoiceLine');
    await switchKind(page, text.kinds.Pivot);
    await page
      .locator('tm-studio-definition [data-section="general"] input')
      .first()
      .fill(freshTitle('Lines pivot'));

    // --- Center is dragged into the rows ---
    await dragField(page, 'Center', 'rows');
    await expect(studioItems(page, 'rows')).toHaveCount(1);

    // --- Amount is added to the measures from the keyboard: Enter on its row opens "Add to" ---
    await fieldRow(page, 'Amount').click();
    await page.keyboard.press('Enter');
    // The arrows move the menu's active item to the measures, and Enter takes it.
    await chooseMenuItem(page, text.addTo.measures);
    await expect(studioItems(page, 'measures')).toHaveCount(1);

    // --- Saved: one field was added by a drag and one through the menu ---
    const id = await saveInStudio(page);
    // Read before the next address unloads the page.
    const added = (await sentTelemetry(page, sent, 'tm.studio.field-added', 2)).map(
      (item) => item.properties,
    );
    expect(added).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ via: 'drag', target: 'rows' }),
        expect.objectContaining({ via: 'menu', target: 'measures' }),
      ]),
    );

    // --- Opened: the pivot draws its rows ---
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page).locator('tbody tr').first()).toBeVisible();
  });

  test("a customer's details page shows its sales by month in a card, bound to the customer", async ({
    page,
    lang,
  }) => {
    const sent = await recordTelemetry(page.context());
    const id = await customerId(page, client, 'C-001');
    const runs = await recordRuns(page.context());
    await page.goto(`/1/customers/${id}`);

    const card = page
      .locator('main tm-details-card')
      .filter({ hasText: REPORT_TEXT[lang].salesByMonth });
    const host = card.locator('tm-report-host.tm-report-host--card');
    // The layout and the card's deferred host are lazy chunks, which this first visit loads.
    await expect(host).toHaveAttribute('data-status', 'ready', { timeout: 15_000 });
    await expect(tableRows(host).first()).toBeVisible();

    // --- One run, of the named inline document, bound to the customer from the first ---
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      inline: { name: 'acme.customer-sales' },
      arguments: { Customer: id },
    });

    const events = await sentTelemetry(page, sent, 'tm.report.run');
    expect(events.at(-1)!['properties']).toMatchObject({
      source: 'inline',
      mode: 'card',
      kind: 'summary',
    });
  });

  test("a customer's details page shows no sales card to a user who may not read the invoice lines", async ({
    page,
    lang,
  }) => {
    // The seed's one customer editor, who reads and saves customers but no invoice, reads Arabic.
    test.skip(lang !== 'ar', 'The seeded customer editor reads Arabic.');
    const id = await customerId(page, client, 'C-001');
    // The administrator's app leaves before the editor's session replaces theirs: an app still
    // running would find another user's session at its next check and restart at the root, its
    // changed-user path, which would cut the navigation below short.
    await page.goto('about:blank');
    await signInAs(page, ACME_PRINCIPALS.editor);
    const runs = await recordRuns(page.context());
    await page.goto(`/1/customers/${id}`);

    // --- The page lands with its other cards, the audit card last, and the sales card never renders ---
    await expect(page.locator('main tm-details-audit')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('main tm-child-grid')).toBeVisible();
    await expect(
      page.locator('main tm-details-card').filter({ hasText: REPORT_TEXT[lang].salesByMonth }),
    ).toHaveCount(0);
    await expect(page.locator('main tm-report-host')).toHaveCount(0);
    expect(runs).toEqual([]);
  });
});
