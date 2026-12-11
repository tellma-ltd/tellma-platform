// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page, expect } from '@playwright/test';
import { type TmAxeViolation } from '@tellma/core-testing/e2e';

import { type AcmeLanguage } from './acme';
import { SHELL_TEXT, openSessionMenu, sessionButton } from './shell';

// The report flows' shared facts (spec 0034 §14, §15): the report pages'
// parts, the studio's, the pivot's and the share dialog's, their texts in
// each project's language, the waits that tell a run has settled, the
// tenant's report API as the app calls it (a stored report saved and
// deleted around a flow, and the rows a drill-through lists), the
// telemetry the app sends, read in the page, and the report surfaces' known
// contrast gaps, which every scan of them leaves out.

// --- Texts ---

/** The report parts' texts the flows match, in a project's language. */
export interface ReportText {
  /** The studio's Report type control's segments, by kind. */
  readonly kinds: Readonly<Record<ReportKind, string>>;
  /** The studio's "Add to" menu's items, by target. */
  readonly addTo: {
    /** A list's or a summary's columns. */
    readonly columns: string;
    /** A summary's columns, as the field's sum. */
    readonly sum: string;
    /** A pivot's rows. */
    readonly rows: string;
    /** A pivot's columns. */
    readonly pivotColumns: string;
    /** A pivot's measures, as the field's sum. */
    readonly measures: string;
    /** A pivot's measures, as the count of the field's values. */
    readonly measuresCount: string;
    /** The filter's expression, at its caret. */
    readonly filter: string;
  };
  /** The studio's root option of the sales invoices' lines. */
  readonly invoiceLines: string;
  /** The tenant's seeded pivot's title. */
  readonly salesByCenter: string;
  /** The credit exposure report's title. */
  readonly creditExposure: string;
  /** The Customer details page's card over the customer's sales. */
  readonly salesByMonth: string;
  /** The output's state when a run finds no rows. */
  readonly noData: string;
  /** The output's state on a details page in create mode. */
  readonly notSaved: string;
  /** A saved report's More actions item that opens the change of owner. */
  readonly transfer: string;
}

/** A report's kind. */
export type ReportKind = 'List' | 'Summary' | 'Pivot' | 'Chart';

/** The texts in each language, as the app's string packs and Acme's resources word them. */
export const REPORT_TEXT: Readonly<Record<AcmeLanguage, ReportText>> = {
  en: {
    kinds: { List: 'List', Summary: 'Summary', Pivot: 'Pivot', Chart: 'Chart' },
    addTo: {
      columns: 'Columns',
      sum: 'Columns (sum)',
      rows: 'Rows',
      pivotColumns: 'Columns',
      measures: 'Measures (sum)',
      measuresCount: 'Measures (count)',
      filter: 'Filter',
    },
    invoiceLines: 'Invoice lines · Sales invoices',
    salesByCenter: 'Sales by center',
    creditExposure: 'Credit exposure',
    salesByMonth: 'Sales by month',
    noData: 'No data for these parameters',
    notSaved: 'Available after saving',
    transfer: 'Transfer ownership',
  },
  ar: {
    kinds: { List: 'قائمة', Summary: 'ملخص', Pivot: 'جدول محوري', Chart: 'رسم بياني' },
    addTo: {
      columns: 'الأعمدة',
      sum: 'الأعمدة (المجموع)',
      rows: 'الصفوف',
      pivotColumns: 'الأعمدة',
      measures: 'المقاييس (المجموع)',
      measuresCount: 'المقاييس (العدد)',
      filter: 'عامل التصفية',
    },
    invoiceLines: 'بنود الفواتير · فواتير المبيعات',
    salesByCenter: 'المبيعات حسب المركز',
    creditExposure: 'التعرض الائتماني',
    salesByMonth: 'المبيعات حسب الشهر',
    noData: 'لا توجد بيانات لهذه المعاملات',
    notSaved: 'متاح بعد الحفظ',
    transfer: 'نقل الملكية',
  },
};

// --- The seed ---

/** The code of the seeded pivot of sales by center, which the Sales role views. */
export const SALES_BY_CENTER = 'acme.sales-by-center';

/**
 * A year no seeded invoice falls in, whatever today's date: the seed dates
 * its invoices back from the day it runs, a few weeks at most, so a year
 * this early never has sales, even early in January.
 */
export const EMPTY_YEAR = 2000;

/** The key of Acme's coded report, and its page's path. */
export const CREDIT_EXPOSURE_PATH = '/1/reports/acme-credit-exposure';

// --- The report page's parts ---

/**
 * The report host of the page's main region.
 *
 * @param page - The page.
 * @returns The host.
 */
export function reportHost(page: Page): Locator {
  return page.locator('main tm-report-host').first();
}

/**
 * The report host's output box: the skeleton, the output, its states and the
 * reloading bar all draw inside it.
 *
 * @param page - The page.
 * @returns The output box.
 */
export function reportOutput(page: Page): Locator {
  return reportHost(page).locator('.tm-report-host__output');
}

/**
 * One of the page's actions, by its id, such as `report.export`: a button of
 * the action bar.
 *
 * @param page - The page.
 * @param id - The action's id.
 * @returns The action's button.
 */
export function pageAction(page: Page, id: string): Locator {
  return page.locator(`main [data-tm-action="${id}"]`);
}

/**
 * Waits until the page's report has settled: its host is ready, waiting or
 * failed, with no run in flight and its output not dimmed.
 *
 * @param page - The page.
 */
export async function reportSettled(page: Page): Promise<void> {
  const host = reportHost(page);
  // The page's record, the host's chunk and the run come in turn on a first visit: on a busy machine, a while.
  await expect(host).toHaveAttribute('data-status', /^(?:ready|waiting|error)$/, {
    timeout: 15_000,
  });
  await expect(host.locator('.tm-report-host__output')).not.toHaveAttribute('aria-busy', 'true');
  await expect(host.locator('.tm-report-host__body--reloading')).toHaveCount(0);
}

/**
 * The parameter bar's field of a parameter, by its label.
 *
 * @param page - The page.
 * @param label - The field's label.
 * @returns The field.
 */
export function parameterField(page: Page, label: string | RegExp): Locator {
  return page.locator('main tm-report-parameter-field').filter({ hasText: label });
}

/**
 * The data rows of a report host's table: a list's or a summary's, its
 * totals row included.
 *
 * @param host - The report host.
 * @returns The rows.
 */
export function tableRows(host: Locator): Locator {
  return host.locator('tm-report-table .tm-grid__row');
}

// --- The pivot ---

/**
 * The page's pivot grid.
 *
 * @param page - The page.
 * @returns The grid.
 */
export function pivotGrid(page: Page): Locator {
  return reportHost(page).locator('table.tm-pivot__table[role="treegrid"]');
}

/**
 * Expands every collapsed row of the page's pivot, one row at a time, until
 * none is left collapsed, and starts over when a run that lands meanwhile
 * puts the pivot back to its initial expansion.
 *
 * @param page - The page.
 */
export async function expandAllRows(page: Page): Promise<void> {
  const collapsed = pivotGrid(page).locator('tr[aria-expanded="false"] .tm-pivot__twisty');
  // A run that lands while the rows are opened redraws the pivot: the count can read 0 while the
  // table is replaced, and the host carries the expansion the clicks built only by its members'
  // identities, so a row can come back collapsed with no click. The rows are opened again until
  // none stays collapsed for a second.
  await expect(async () => {
    for (let opened = 0; opened < 100 && (await collapsed.count()) > 0; opened++) {
      const before = await pivotGrid(page).locator('tbody tr').count();
      await collapsed.first().click();
      await expect.poll(() => pivotGrid(page).locator('tbody tr').count()).toBeGreaterThan(before);
    }
    await expect(collapsed).toHaveCount(0, { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * The pivot's leaf rows: the rows with no children, the totals row left out.
 *
 * @param page - The page.
 * @returns The rows.
 */
export function leafRows(page: Page): Locator {
  return pivotGrid(page).locator(
    'tbody tr[aria-level]:not([aria-expanded]):not(:has(.tm-pivot__cell--total.tm-pivot__row-header))',
  );
}

/**
 * Reads a number as the pivot or a table writes it, in either digit set,
 * grouping separators dropped.
 *
 * @param text - The written number.
 * @returns The number.
 */
export function readNumber(text: string): number {
  const latin = text
    .replace(/[٠-٩]/gu, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[٫]/gu, '.')
    .replace(/[,٬\s]/gu, '');
  return Number(latin);
}

/**
 * The number of leading columns a pivot keeps sticky at a host width, by the
 * pivot's sticky rule: none below 300 px; from 300 px the row header,
 * whose default width is 40% of the host held between 120 and 280 px, and
 * each attribute at its 96 px default while the block fits in 40% of the
 * host.
 *
 * @param hostWidth - The pivot's width.
 * @param attributes - The pivot's attribute columns.
 * @returns The sticky columns.
 */
export function expectedSticky(hostWidth: number, attributes: number): number {
  if (hostWidth < 300) {
    return 0;
  }
  const limit = 0.4 * hostWidth;
  let width = Math.min(280, Math.max(120, Math.round(limit)));
  let count = 1;
  while (count <= attributes && width + 96 <= limit) {
    width += 96;
    count++;
  }
  return count;
}

/**
 * How many cells of the pivot's first body row carry the sticky class: the
 * row header and the attribute cells that stick.
 *
 * @param page - The page.
 * @returns The number of sticky cells.
 */
export async function stickyCount(page: Page): Promise<number> {
  return pivotGrid(page).locator('tbody tr').first().locator('.tm-pivot__sticky').count();
}

// --- The language ---

/** Each language's name as the session menu's language submenu lists it. */
const NATIVE_NAMES: Readonly<Record<AcmeLanguage, string>> = { en: 'English', ar: 'العربية' };

/**
 * Switches the app's language through the session menu, and waits until the
 * page reads it. Hold the user's writes first (`holdUserWrites`), so the
 * shared principal's stored language never changes, and put it back once the
 * page is gone (`restoreLanguage`), in case a write got past the hold.
 *
 * @param page - The page.
 * @param from - The language the page reads now.
 * @param to - The other language.
 */
export async function switchLanguage(
  page: Page,
  from: AcmeLanguage,
  to: AcmeLanguage,
): Promise<void> {
  const menu = await openSessionMenu(page, from);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[from].language}`) }).click();
  await page.getByRole('menuitemradio', { name: NATIVE_NAMES[to] }).click();
  // The switch re-renders the whole app in the other language: on a busy machine, a while.
  await expect(page.locator('html')).toHaveAttribute('lang', to, { timeout: 15_000 });
  await expect(sessionButton(page, to)).toBeVisible({ timeout: 15_000 });
}

// --- The studio ---

/**
 * Opens the studio of a new report over a root, and waits for its fields.
 *
 * @param page - The page.
 * @param root - The root entity, such as `acme.SalesInvoiceLine`.
 */
export async function openStudio(page: Page, root: string): Promise<void> {
  await page.goto(`/1/reports/new?root=${encodeURIComponent(root)}`);
  // The studio's route and its root's fields load on the first visit: on a busy machine, a while.
  await expect(page.locator('tm-path-picker li[role="treeitem"]').first()).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * The studio's field tree's row of a field: the tree whose rows drag into
 * the term lists, not a path tree another editor of the studio shows.
 *
 * @param page - The page.
 * @param path - The field's path, such as `Amount`.
 * @returns The row.
 */
export function fieldRow(page: Page, path: string): Locator {
  return page.locator(
    `tm-path-picker li[role="treeitem"][data-key="${path}"] > .tm-tree__row[draggable="true"]`,
  );
}

/**
 * The studio's items of one of its term lists.
 *
 * @param page - The page.
 * @param list - The list, such as `columns` or `measures`.
 * @returns The items' open buttons.
 */
export function studioItems(page: Page, list: string): Locator {
  return page.locator(`tm-studio-terms[data-list="${list}"] .tm-studio-terms__open`);
}

/**
 * Adds a field through its "Add to" menu, opened with Enter on its row, and
 * waits for it to land in its list. Enter, not a double-click, which on a
 * navigation's row expands it.
 *
 * @param page - The page.
 * @param path - The field's path.
 * @param target - The menu item's text.
 * @param list - The list it lands in.
 */
export async function addThroughMenu(
  page: Page,
  path: string,
  target: string,
  list: string,
): Promise<void> {
  const before = await studioItems(page, list).count();
  await fieldRow(page, path).click();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: target, exact: true }).click();
  await expect(studioItems(page, list)).toHaveCount(before + 1);
}

/** A viewport tall enough to show the field tree's rows and the studio's term lists at once. */
export const STUDIO_DRAG_VIEWPORT = { width: 1280, height: 1200 } as const;

/** The most presses {@link tabTo} spends reaching a control, a page's whole tab order. */
const MAX_TABS = 100;

/**
 * Moves focus with Tab, or Shift+Tab, until an element matching a selector
 * holds it: the way a keyboard user reaches a control, so a control out of
 * the tab order fails the flow.
 *
 * @param page - The page.
 * @param selector - The element focus must reach.
 * @param key - The key, Tab or Shift+Tab.
 */
export async function tabTo(
  page: Page,
  selector: string,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
): Promise<void> {
  const reached = (): Promise<boolean> =>
    page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, selector);
  for (let press = 0; press < MAX_TABS && !(await reached()); press++) {
    await page.keyboard.press(key);
  }
  expect(await reached(), `${key} reaches ${selector}`).toBe(true);
}

/**
 * Takes an item of the open menu from the keyboard: Home, then the arrows
 * to the item, then Enter.
 *
 * @param page - The page.
 * @param name - The item's text.
 */
export async function chooseMenuItem(page: Page, name: string): Promise<void> {
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const names = (await menu.getByRole('menuitem').allInnerTexts()).map((text) => text.trim());
  const steps = names.indexOf(name);
  expect(steps, `the menu holds ${name}`).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Home');
  for (let step = 0; step < steps; step++) {
    await page.keyboard.press('ArrowDown');
  }
  await expect(menu.getByRole('menuitem', { name, exact: true })).toHaveAttribute(
    'data-active',
    'true',
  );
  await page.keyboard.press('Enter');
}

/**
 * Moves the studio's field tree's focus with the arrows to a field's row:
 * into the tree's tab stop, Home, then down until the field has it.
 *
 * @param page - The page, on the studio.
 * @param path - The field's path.
 */
export async function focusField(page: Page, path: string): Promise<void> {
  // The studio's own field tree: the drill-through columns' picker has no draggable rows. Its
  // roving tab stop is focused directly, as the flows test the tree's arrows, not its place in the tab order.
  const tree = page.locator('tm-path-picker:has(.tm-tree__row[draggable="true"]) [role="tree"]');
  await tree.evaluate((element) => {
    const stop = element.matches('[tabindex="0"]')
      ? element
      : element.querySelector('[tabindex="0"]');
    (stop as HTMLElement | null)?.focus();
  });
  const target = `li[data-key="${path}"], li[data-key="${path}"] > *`;
  await page.keyboard.press('Home');
  for (let step = 0; step < 40; step++) {
    if (await page.evaluate((target) => document.activeElement?.matches(target) ?? false, target)) {
      return;
    }
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`The arrows never reached the field ${path}`);
}

/**
 * Drags a field from the field tree onto a term list's frame. The row and
 * the list must both be in the viewport (see {@link STUDIO_DRAG_VIEWPORT}):
 * a native drag the page has to scroll for never starts.
 *
 * @param page - The page.
 * @param path - The field's path.
 * @param list - The list, such as `rows`.
 */
export async function dragField(page: Page, path: string, list: string): Promise<void> {
  const source = fieldRow(page, path);
  const target = page.locator(`tm-studio-terms[data-list="${list}"] .tm-reorder-list__frame`);
  // A native drag, step by step: the pointer picks the row up, moves onto the list until the list
  // shows the drag over it, and only then lets go, so a busy page never drops before the list
  // has seen the drag arrive.
  await source.hover();
  await page.mouse.down();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await expect(target).toHaveClass(/(?:^|\s)tm-drop-target--over(?:\s|$)/);
  await page.mouse.up();
}

/**
 * Switches the studio's report type.
 *
 * @param page - The page.
 * @param kind - The kind's segment text.
 */
export async function switchKind(page: Page, kind: string): Promise<void> {
  // The segment's native radio lies over its label and takes the click.
  const segment = page
    .locator('tm-studio-definition')
    .getByRole('radio', { name: kind, exact: true });
  await segment.click();
  await expect(segment).toBeChecked();
}

/**
 * The studio's preview's report host.
 *
 * @param page - The page.
 * @returns The host.
 */
export function previewHost(page: Page): Locator {
  return page.locator('tm-studio-preview tm-report-host');
}

// --- The tenant's API, as the app calls it ---

/**
 * Loads the tenant's home and reads the `Tellma-Client` header its first
 * API call carries, which the flows' own calls repeat.
 *
 * @param page - A page of the app, signed in.
 * @returns The header's value.
 */
export async function clientHeader(page: Page): Promise<string> {
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  return (await call).headers()['tellma-client']!;
}

/**
 * Posts one call of tenant 1's web surface from the page, as the app does.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param route - The route under `/1/api/web/`.
 * @param body - The call's body.
 * @returns The answer's status and body.
 */
export function call(
  page: Page,
  client: string,
  route: string,
  body: unknown,
): Promise<{ readonly status: number; readonly text: string }> {
  return page.evaluate(
    async ({ client, route, body }) => {
      const response = await fetch(`/1/api/web/${route}`, {
        method: 'POST',
        headers: { 'Tellma-Client': client, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, text: await response.text() };
    },
    { client, route, body },
  );
}

/**
 * The rows of a query of tenant 1, every page of them.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param segment - The entity's segment, such as `sales-invoice-lines`.
 * @param select - The columns.
 * @param filters - The filters, joined by and.
 * @returns The rows' cells, in the select's order.
 */
export async function queryRows(
  page: Page,
  client: string,
  segment: string,
  select: string,
  filters: readonly string[],
): Promise<readonly (readonly unknown[])[]> {
  const answer = await call(page, client, `${segment}/query`, {
    select,
    filters,
    take: 1000,
    includeInactive: true,
  });
  expect(answer.status, answer.text.slice(0, 600)).toBe(200);
  return (JSON.parse(answer.text) as { rows: { rows: unknown[][] } }).rows.rows;
}

/**
 * A stored report's id, by its code.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param code - The report's code.
 * @returns The id.
 */
export async function reportId(page: Page, client: string, code: string): Promise<number> {
  const rows = await queryRows(page, client, 'reports', 'Id', [`Code = '${code}'`]);
  expect(rows, `the report ${code}`).toHaveLength(1);
  return rows[0]![0] as number;
}

/** A stored report a flow saves through the API. */
export interface SavedReport {
  /** Its title, in the first language. */
  readonly title: string;
  /** Its root entity. */
  readonly root: string;
  /** Its kind. */
  readonly kind: ReportKind;
  /** Its document. */
  readonly document: object;
}

/**
 * Saves a new stored report, owned by the signed-in user.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param report - The report.
 * @returns Its id.
 */
export async function saveReport(page: Page, client: string, report: SavedReport): Promise<number> {
  const answer = await call(page, client, 'reports/save', {
    entities: [
      {
        Id: 0,
        Title: report.title,
        Root: report.root,
        Kind: report.kind,
        DefinitionJson: JSON.stringify(report.document),
      },
    ],
    returnEntities: true,
  });
  expect(answer.status, answer.text.slice(0, 600)).toBe(200);
  const saved = JSON.parse(answer.text) as { ids?: number[]; entities?: { Id: number }[] };
  const id = saved.ids?.[0] ?? saved.entities?.[0]?.Id;
  expect(typeof id, answer.text.slice(0, 600)).toBe('number');
  return id!;
}

/**
 * Deletes stored reports a flow saved. A report already gone is no failure.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header.
 * @param ids - The reports' ids.
 */
export async function deleteReports(
  page: Page,
  client: string,
  ids: readonly number[],
): Promise<void> {
  if (ids.length > 0) {
    const answer = await call(page, client, 'reports/delete', { ids });
    expect([200, 204, 404], answer.text.slice(0, 600)).toContain(answer.status);
  }
}

/**
 * A title no other run uses, so parallel workers and later runs never meet
 * each other's reports.
 *
 * @param prefix - The title's start.
 * @returns The title.
 */
export function freshTitle(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

// --- Runs ---

/** A run's request body, as the app sent it. */
export type SentRun = Readonly<Record<string, unknown>>;

/** The route a coded report with its own endpoint runs through: the credit exposure report's. */
export const CREDIT_EXPOSURE_RUN = '**/1/api/web/acme-reports/credit-exposure';

/**
 * Records the body of every run of a route the context's pages and their
 * service worker send, oldest first. A context route sees them all: the
 * service worker may send a run, and neither a page's routes nor its
 * request events see a worker's requests. Each run goes on to the server
 * untouched, through any route registered before this one.
 *
 * @param context - The context.
 * @param url - The runs' route: the reports' own by default; a coded report with its own endpoint runs through that.
 * @returns The runs' bodies, which grow as the pages send more.
 */
export async function recordRuns(
  context: BrowserContext,
  url = '**/1/api/web/reports/run',
): Promise<SentRun[]> {
  const runs: SentRun[] = [];
  await context.route(url, (route) => {
    runs.push(JSON.parse(route.request().postData() ?? '{}') as SentRun);
    return route.fallback();
  });
  return runs;
}

// --- Telemetry ---

/** One telemetry item the app handed to its relay. */
export interface SentItem {
  /** The item's name, such as `tm.report.run`. */
  readonly name: string;
  /** The item's properties. */
  readonly properties: Readonly<Record<string, unknown>>;
}

/** The telemetry items the pages of a context sent, oldest first. */
export type SentTelemetry = SentItem[];

/** A window whose app's telemetry batches are handed to the flow. */
interface TelemetryWindow extends Window {
  /** Hands one batch's body to the flow. */
  __acmeTelemetrySent?: (body: string) => Promise<void>;
}

/**
 * Records the telemetry items the app hands to `fetch` in every page of a
 * context, across its navigations. The batches are read in the page, not on
 * the network: the service worker carries them, and the page's side of such a
 * post is reported unreliably. Install it before the context's first
 * navigation, and read it with {@link sentTelemetry}.
 *
 * @param context - The context.
 * @returns The items, which grow as the pages send more.
 */
export async function recordTelemetry(context: BrowserContext): Promise<SentTelemetry> {
  const sent: SentTelemetry = [];
  await context.exposeFunction('__acmeTelemetrySent', (body: string) => {
    // The app sends each batch as a JSON string: the envelope and its items.
    const batch = JSON.parse(body) as { items?: SentItem[] };
    for (const item of batch.items ?? []) {
      sent.push({ name: item.name, properties: item.properties });
    }
  });
  await context.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname.endsWith('/api/client-telemetry') && typeof init?.body === 'string') {
        void (window as TelemetryWindow).__acmeTelemetrySent?.(init.body);
      }
      return fetch(input, init);
    };
  });
  return sent;
}

/**
 * Makes the page send the telemetry it holds, as it does when it is left, and
 * returns, once enough have arrived, every item of a name the context's pages
 * sent so far. A synthetic pagehide sends the queue with the page still open;
 * until enough have arrived, each poll sends one again, for an item queued
 * after the last.
 * Read the items before a full navigation: the batch a page sends as it
 * unloads may never reach the flow.
 *
 * @param page - The page.
 * @param sent - The context's record.
 * @param name - The items' name.
 * @param atLeast - How many of them to wait for.
 * @returns The items, oldest first.
 */
export async function sentTelemetry(
  page: Page,
  sent: SentTelemetry,
  name: string,
  atLeast = 1,
): Promise<readonly SentItem[]> {
  // An item the app queues after a pagehide waits for the next one, so each poll short of the count sends again.
  const count = (): number => sent.filter((item) => item.name === name).length;
  await expect
    .poll(async () => {
      if (count() < atLeast) {
        await page.evaluate(() =>
          window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })),
        );
      }
      return count();
    })
    .toBeGreaterThanOrEqual(atLeast);
  return sent.filter((item) => item.name === name);
}

// --- The known contrast gaps ---

/**
 * The report elements whose text is known to fail AA's 4.5:1 contrast, as
 * selectors of the elements axe names, one entry per gap: a scan of a report
 * surface leaves them out of the contrast rule alone, so every other rule
 * still holds on them, and each gap's own test pins it, so its fix shows and
 * its entry goes.
 */
export const KNOWN_CONTRAST = {
  /**
   * A report host's footer "Updated" time, wherever a host shows: muted text
   * in English light, #7C8E94 on white, about 3.4:1.
   */
  footerTime: '.tm-report-host__updated > time',
  /** A parameter's "Default" tag: the same muted text in English light. */
  parameterDefault: '.tm-report-parameter-field__default',
  /**
   * The studio's Fields and Definition panels' labels and pills, and its
   * empty preview, in the light theme, whose side panels take dark
   * backgrounds.
   */
  studioPanels: '.tm-path-picker__label, .tm-path-picker__pill, .tm-studio-preview__empty',
} as const;

/**
 * A scan's violations without the known contrast gaps given: a contrast
 * violation drops each element that is, or sits inside, one of them, and
 * goes once none is left. Each element is found in the page by the
 * selector axe names it with, which is unique, so a gap matches its own
 * element and no other, whatever the selector reads.
 *
 * @param page - The scanned page.
 * @param violations - The scan's violations.
 * @param gaps - The gaps to leave out, each a selector such as {@link KNOWN_CONTRAST}'s.
 * @returns The violations left.
 */
export async function withoutKnownContrast(
  page: Page,
  violations: readonly TmAxeViolation[],
  gaps: readonly string[],
): Promise<readonly TmAxeViolation[]> {
  const known = gaps.join(', ');
  const left: TmAxeViolation[] = [];
  for (const violation of violations) {
    const targets =
      violation.id !== 'color-contrast' || known === ''
        ? violation.targets
        : await page.evaluate(
            ({ targets, known }) =>
              targets.filter((target) => {
                // A target that names no element of this document, such as a frame's, stays.
                try {
                  return document.querySelector(target)?.closest(known) == null;
                } catch {
                  return true;
                }
              }),
            { targets: violation.targets, known },
          );
    if (targets.length > 0) {
      left.push({ ...violation, targets });
    }
  }
  return left;
}
