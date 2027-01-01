// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Download, Locator, Page, Response } from '@playwright/test';
import { tmFetchRoute } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect } from './acme';
import { gridRows, settleRead } from './search';
import { callWeb } from './tabs';
import { writeWorkbook } from './workbook';

// The search page's Export and Import, which the export and import flows
// share: the texts they match, the controls and the dialog, a POST to one
// of an entity's routes, the sandbox customers each flow imports again,
// and the starts of a background export and a background import, of a small
// file or of one more row than a chunk holds.

/** The Export and Import texts the flows match, in a project's language. */
export interface TransferText {
  /** The Export menu's export of the grid as shown. */
  readonly exportGrid: string;
  /** The Export menu's export of every editable column, for an import. */
  readonly exportForImport: string;
  /** The import dialog's mode that updates the rows the file names. */
  readonly update: string;
  /** The import dialog's mode that updates the rows the file names and adds the rest. */
  readonly upsert: string;
  /** The toast of a job that started in the background. */
  readonly started: string;
  /** That toast's action, which opens the job's page. */
  readonly track: string;
  /** A succeeded job's status. */
  readonly succeeded: string;
  /** The title of an export's ready notice. */
  readonly exportReady: RegExp;
  /** A ready export's toast action, which downloads its file. */
  readonly download: string;
}

/** The texts in each language, as the app's string packs word them. */
export const TRANSFER_TEXT: Readonly<Record<AcmeLanguage, TransferText>> = {
  en: {
    exportGrid: 'Export grid',
    exportForImport: 'Export for import',
    update: 'Update existing rows',
    upsert: 'Add and update',
    started: 'Started in the background.',
    track: 'Track',
    succeeded: 'Succeeded',
    exportReady: /Your export .+ is ready/,
    download: 'Download',
  },
  ar: {
    exportGrid: 'تصدير الجدول',
    exportForImport: 'تصدير للاستيراد',
    update: 'تحديث الصفوف الموجودة',
    upsert: 'إضافة وتحديث',
    started: 'بدأ التنفيذ في الخلفية.',
    track: 'متابعة',
    succeeded: 'نجحت',
    exportReady: /التصدير .+ جاهز/,
    download: 'تنزيل',
  },
};

/**
 * The sandbox customers the flows import again, by code: one per flow and
 * project, so no two parallel runs write one row. An update import of a
 * customer's own export writes its values back unchanged.
 */
export const IMPORT_CODES: Readonly<
  Record<'mouse' | 'keyboard' | 'background', Readonly<Record<AcmeLanguage, string>>>
> = {
  mouse: { en: 'C-050', ar: 'C-052' },
  keyboard: { en: 'C-054', ar: 'C-056' },
  background: { en: 'C-042', ar: 'C-044' },
};

/**
 * The page header's Export: the menu's button, or the one button a menu of
 * one item becomes.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function exportButton(page: Page): Locator {
  return page.locator('tm-search-host [data-tm-export]');
}

/**
 * The page header's Import.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function importButton(page: Page): Locator {
  return page.locator('tm-search-host [data-tm-import]');
}

/**
 * The import dialog, in its modal at the document's root.
 *
 * @param page - The page.
 * @returns Its locator.
 */
export function importDialog(page: Page): Locator {
  return page.locator('tm-import-dialog');
}

/**
 * Whether a response answers a POST to one of an entity's routes in a tenant.
 *
 * @param response - The response.
 * @param tenant - The tenant's id.
 * @param route - The route under the entity's segment, such as `customers/export`.
 * @returns Whether it does.
 */
export function isPost(response: Response, tenant: number, route: string): boolean {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === `/${tenant}/api/web/${route}`
  );
}

/**
 * Opens the Export menu with a click and clicks one of its items, which
 * downloads the file.
 *
 * @param page - The page.
 * @param item - The item's name.
 * @returns The download.
 */
export async function exportByMenu(page: Page, item: string): Promise<Download> {
  await exportButton(page).click();
  // Listening starts before the click, so a download that starts at once is not missed.
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: item }).click();
  return download;
}

// --- The background starts ---

/** What the server answers a background start with: its job and, for an import, the row that follows it. */
export interface StartedJob {
  /** The queued job's id. */
  readonly jobId: number;
  /** The import's id; `null` for an export, whose row the job inserts once it ends. */
  readonly resourceId: number | null;
}

/** What a background export exports, and from where. */
export interface BackgroundExportOptions {
  /** Whether the page already shows the customers' grid, so the start opens no page of its own. */
  readonly opened?: boolean;
  /** The tenant whose customers it exports: the sandbox, 2, when omitted. */
  readonly tenant?: number;
  /** The search that narrows the customers the page opens with; every customer when omitted. */
  readonly search?: string;
}

/**
 * Starts a background export of a tenant's customers from their search
 * page, as a too-large export does: the synchronous export is answered as
 * refused over the server's row limit, naming the background export as its
 * remedy, so the page sends the same body to the server's `export/start`,
 * which queues a real job.
 *
 * @param page - The page, signed in as a user who reads the customers.
 * @param lang - The project's language.
 * @param options - The tenant, the search, and whether the page shows them already.
 * @returns The started job.
 */
export async function startBackgroundExport(
  page: Page,
  lang: AcmeLanguage,
  { opened = false, tenant = 2, search }: BackgroundExportOptions = {},
): Promise<StartedJob> {
  // A sample export is far below the row limit, so the refusal is the one answer served here.
  await page.context().route(
    (url) => url.pathname === `/${tenant}/api/web/customers/export`,
    (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 413,
            contentType: 'application/problem+json',
            json: {
              code: 'limit-exceeded',
              arguments: {
                limit: 'Excel.Export.RowLimitExceeded',
                actual: 70000,
                maximum: 50000,
                remedy: 'export/start',
              },
            },
          })
        : route.fallback(),
  );
  if (!opened) {
    const query = search === undefined ? '' : `&q=${encodeURIComponent(search)}`;
    await settleRead(page, 'customers', () => page.goto(`/${tenant}/customers?view=grid${query}`));
  }
  await expect(gridRows(page).first()).toBeVisible();
  const started = page.waitForResponse((response) =>
    isPost(response, tenant, 'customers/export/start'),
  );
  await exportButton(page).click();
  await page.getByRole('menuitem', { name: TRANSFER_TEXT[lang].exportGrid }).click();
  return accepted(await started);
}

/**
 * Starts a background import of one sandbox customer from the customers'
 * search page: its own export for import, imported again as an update. A
 * sample file is far below the synchronous limits, so the inspection's
 * answer is read as the server's, with the plan saying the file needs the
 * background; the dialog then sends `import/start`, which inserts the
 * import's row and queues its job for real.
 *
 * @param page - The page, signed in as a user who creates and edits customers.
 * @param lang - The project's language.
 * @param code - The customer's code.
 * @param file - Where the exported workbook is saved.
 * @returns The started job, with the import's id.
 */
export async function startBackgroundImport(
  page: Page,
  lang: AcmeLanguage,
  code: string,
  file: string,
): Promise<StartedJob> {
  await settleRead(page, 'customers', () =>
    page.goto(`/2/customers?view=grid&q=${encodeURIComponent(code)}`),
  );
  await expect(gridRows(page)).toHaveCount(1);
  await (await exportByMenu(page, TRANSFER_TEXT[lang].exportForImport)).saveAs(file);

  // --- The plan as the server reads it, but for a file the background alone may import ---
  await page.context().route(
    (url) => url.pathname === '/2/api/web/customers/inspect-import',
    async (route) => {
      if (route.request().method() !== 'POST') {
        return route.fallback();
      }
      const response = await tmFetchRoute(route);
      const plan = (await response.json()) as Record<string, unknown>;
      return route.fulfill({ response, json: { ...plan, requiresBackground: true } });
    },
  );

  // --- The file uploads and its check shows; as an update, it starts in the background ---
  await importButton(page).click();
  const dialog = importDialog(page);
  await expect(dialog).toHaveAttribute('data-step', 'file');
  const inspected = page.waitForResponse((response) =>
    isPost(response, 2, 'customers/inspect-import'),
  );
  const chooser = page.waitForEvent('filechooser');
  await dialog.locator('tm-dropzone').click();
  await (await chooser).setFiles(file);
  expect((await inspected).ok(), 'the inspection').toBe(true);
  await expect(dialog).toHaveAttribute('data-step', 'check');
  await dialog.getByRole('radio', { name: TRANSFER_TEXT[lang].update }).check();
  await expect(dialog.locator('[data-tm-import-row-key]')).toBeVisible();
  const started = page.waitForResponse((response) => isPost(response, 2, 'customers/import/start'));
  await dialog.locator('[data-tm-import-run]').click();
  const job = await accepted(await started);
  expect(job.resourceId, 'the import row').not.toBeNull();
  await expect(dialog).toHaveCount(0);
  return job;
}

/** The rows of one chunk of a background import, the server's default. */
export const IMPORT_CHUNK_ROWS = 10_000;

/** The columns of the workbook {@link startChunkedImport} writes. */
const CHUNKED_COLUMNS = ['Code', 'Name', 'CustomerType', 'CreditLimit'] as const;

/**
 * A customer as {@link startChunkedImport}'s workbook holds it: its code,
 * name, type and credit limit.
 */
export type ImportedCustomer = readonly [
  code: string,
  name: string,
  customerType: string,
  creditLimit: number,
];

/**
 * Writes a workbook of more customers than one chunk holds and starts its
 * import from the customers' search page: the file's check says it imports
 * in the background and is saved in parts, since it has more rows than one
 * save holds, and Add and update starts it there.
 *
 * @param page - The page, signed in as a user who creates and edits customers.
 * @param lang - The project's language.
 * @param tenant - The tenant the customers are imported into.
 * @param file - Where the workbook is written.
 * @param customers - The customers, more than {@link IMPORT_CHUNK_ROWS} of them.
 * @returns The started job, with the import's id.
 */
export async function startChunkedImport(
  page: Page,
  lang: AcmeLanguage,
  tenant: number,
  file: string,
  customers: readonly ImportedCustomer[],
): Promise<StartedJob> {
  await writeWorkbook(file, 'Customers', CHUNKED_COLUMNS, customers);

  // --- The file uploads and its check shows the background, in parts; Add and update starts it ---
  await settleRead(page, 'customers', () => page.goto(`/${tenant}/customers?view=grid`));
  await expect(gridRows(page).first()).toBeVisible();
  await importButton(page).click();
  const dialog = importDialog(page);
  await expect(dialog).toHaveAttribute('data-step', 'file');
  const inspected = page.waitForResponse((response) =>
    isPost(response, tenant, 'customers/inspect-import'),
  );
  const chooser = page.waitForEvent('filechooser');
  await dialog.locator('tm-dropzone').click();
  await (await chooser).setFiles(file);
  expect((await inspected).ok(), 'the inspection').toBe(true);
  await expect(dialog).toHaveAttribute('data-step', 'check');
  await expect(dialog.locator('[data-tm-import-large="parts"]')).toBeVisible();
  await dialog.getByRole('radio', { name: TRANSFER_TEXT[lang].upsert }).check();
  await expect(dialog.locator('[data-tm-import-row-key]')).toBeVisible();
  const started = page.waitForResponse((response) =>
    isPost(response, tenant, 'customers/import/start'),
  );
  await dialog.locator('[data-tm-import-run]').click();
  const job = await accepted(await started);
  expect(job.resourceId, 'the import row').not.toBeNull();
  await expect(dialog).toHaveCount(0);
  return job;
}

/**
 * A customer's stored credit limit, read through a tenant's API.
 *
 * @param context - A signed-in context of a user who reads the customers.
 * @param tenant - The tenant.
 * @param code - The customer's code.
 * @returns The limit, or `null` when no customer has the code.
 */
export async function storedCreditLimit(
  context: BrowserContext,
  tenant: number,
  code: string,
): Promise<number | null> {
  const response = await callWeb(
    context,
    'customers/query',
    { select: 'CreditLimit', filters: [`Code = '${code}'`], take: 1 },
    tenant,
  );
  const body = (await response.json()) as { readonly rows?: { readonly rows: [unknown][] } };
  const row = body.rows?.rows[0];
  return row === undefined ? null : Number(row[0]);
}

/**
 * Answers every read of an import's page with its job still running at 40%
 * and no result yet, the state a page that lands while the job runs shows,
 * until the flow releases the job; every read after that is the server's. A
 * sample import ends within moments of its start, so this is how a flow
 * watches the page follow the job to the outcome the server holds.
 *
 * The page re-reads on each of the job's own events and on its poll, and on a
 * busy host the real job may still be running when the page lands. Answering
 * only the first read would let such a re-read show the outcome before the
 * flow sees the running state, so the running answer holds until released.
 *
 * @param context - The context whose page reads the import.
 * @param job - The import's job.
 * @returns Releases the job: every read after the call is the server's.
 */
export async function landWhileRunning(
  context: BrowserContext,
  job: StartedJob,
): Promise<() => void> {
  let held = true;
  await context.route(
    (url) => url.pathname === '/2/api/web/imports/get',
    async (route) => {
      if (!held || route.request().method() !== 'POST') {
        return route.fallback();
      }
      const response = await tmFetchRoute(route);
      const answer = (await response.json()) as {
        entities: Record<string, unknown>[];
        related?: Record<string, Record<string, unknown>[]>;
      };
      // The wire leaves null members out, so a row with no result yet has no member at all.
      const [row] = answer.entities;
      delete row?.['resultJson'];
      for (const job of answer.related?.['core.Job'] ?? []) {
        job['status'] = 'Running';
        job['progressPercent'] = 40;
      }
      return route.fulfill({ response, json: answer });
    },
  );
  return () => {
    held = false;
  };
}

/**
 * Reads a background start's answer: 202 with its job's id.
 *
 * @param response - The start's response.
 * @returns The started job.
 */
export async function accepted(response: Response): Promise<StartedJob> {
  expect(response.status(), 'the background start').toBe(202);
  // The wire leaves null members out, so an export's row id is absent rather than null.
  const body = (await response.json()) as { jobId?: unknown; resourceId?: unknown };
  expect(Number.isInteger(body.jobId), `the job id: ${String(body.jobId)}`).toBe(true);
  return {
    jobId: body.jobId as number,
    resourceId: (body.resourceId as number | undefined) ?? null,
  };
}
