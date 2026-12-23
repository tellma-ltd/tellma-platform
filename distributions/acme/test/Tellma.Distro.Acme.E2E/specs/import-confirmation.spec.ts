// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { toasts } from '../support/attention';
import { gridRows, settleRead } from '../support/search';
import { storeLanguage } from '../support/shell';
import { callWeb } from '../support/tabs';
import { IMPORTS_TENANTS } from '../support/tenant-imports';
import {
  TRANSFER_TEXT,
  accepted,
  importButton,
  importDialog,
  isPost,
  type StartedJob,
} from '../support/transfer';
import { writeWorkbook } from '../support/workbook';

// An import that pauses on a warning in its second chunk, against the real
// server (spec 0032 §11, §13). Each flow imports, as Add and update, a
// workbook of one more customer than a chunk holds: the first ten thousand
// rows save in the first chunk, and the last one, whose credit limit is above
// Acme's high-limit threshold and new on every run, raises the confirmable
// warning in the second, so the job waits for its requester. The file is too
// large for a synchronous import, so the server itself sends it to the
// background. Each project runs in a tenant of its own, administered by a
// principal of its own, so no other flow sees its ten thousand customers, and
// each flow imports customers of its own codes, the same on every run, so a
// rerun on a kept database updates them rather than adding more.
//
// The first flow follows the job's notice to the Import page, which lists the
// warning at its row with Acme's message, and Confirm finishes the import;
// the second stops the next one from the page, which then says it stopped and
// lists the rows its first chunk saved. They run one after the other, so one
// flow's notice never toasts on the other's page.

/** The rows of one chunk of a background import, the server's default. */
const CHUNK_ROWS = 10_000;

/** The credit limit above which Acme asks to confirm a customer's limit. */
const HIGH_CREDIT_LIMIT = 10_000_000;

/** A flow's ending: confirmed, or stopped. */
type ImportFlow = 'confirm' | 'stop';

/** What the flows match on the pages, in a project's language. */
interface PausedText {
  /** The notice of a job that waits for one warning's confirmation. */
  readonly notice: string;
  /** The notice toast's action, which opens its target. */
  readonly view: string;
  /** Acme's message of the high credit limit's warning. */
  readonly warning: RegExp;
  /** The stop confirmation's confirming button. */
  readonly stop: string;
}

/** The texts in each language, as the platform's strings and Acme's resources word them. */
const PAUSED_TEXT: Readonly<Record<AcmeLanguage, PausedText>> = {
  en: {
    notice: 'A job is waiting for you to confirm a warning.',
    view: 'View',
    warning:
      /^The credit limit is above 10,000,000, which is unusually high\. Confirm that it’s correct\.$/u,
    stop: 'Stop import',
  },
  ar: {
    notice: 'مهمة بانتظار تأكيدك لتحذير واحد.',
    view: 'عرض',
    warning: /^حد الائتمان أعلى من .+، وهذا مرتفع على نحو غير معتاد\. يُرجى التأكد من صحته\.$/u,
    stop: 'إيقاف الاستيراد',
  },
};

/** A started import, and the row its second chunk warns about. */
interface PausedImport {
  /** The import's job and row. */
  readonly job: StartedJob;
  /** The code of the first chunk's last customer, whose limit is 1000. */
  readonly chunkLast: string;
  /** The code of the customer whose limit raises the warning. */
  readonly warned: string;
  /** The limit the file gives it. */
  readonly limit: number;
}

/**
 * Signs in as the project's imports tester, stores the project's language
 * as the tester's own in the tenant, and warms the app there.
 *
 * @param page - The page.
 * @param lang - The project's language.
 */
async function openTenant(page: Page, lang: AcmeLanguage): Promise<void> {
  const tenant = IMPORTS_TENANTS[lang];
  await signInAs(page, tenant.admin);
  await storeLanguage(page, lang, tenant.id);
  await warmUp(page, `/${tenant.id}`);
}

/**
 * Writes the flow's workbook and starts its import from the customers'
 * search page: the file's check says it imports in the background and is
 * saved in parts, since it has a row more than one save holds, and Add and
 * update starts it there.
 *
 * @param page - The page, signed in as the project's imports tester.
 * @param lang - The project's language.
 * @param flow - The flow, whose customers the file names.
 * @param file - Where the workbook is written.
 * @returns The started import.
 */
async function startPausingImport(
  page: Page,
  lang: AcmeLanguage,
  flow: ImportFlow,
  file: string,
): Promise<PausedImport> {
  const tenant = IMPORTS_TENANTS[lang].id;

  // --- The workbook: a chunk's worth of plain customers, then one whose limit is new and too high ---
  const code = (n: number): string =>
    `IMP-${lang.toUpperCase()}-${flow.toUpperCase()}-${String(n).padStart(5, '0')}`;
  const rows = Array.from({ length: CHUNK_ROWS }, (_, n) => [
    code(n + 1),
    `Imported ${String(n + 1)}`,
    'Retail',
    1000,
  ]);
  const warned = code(CHUNK_ROWS + 1);
  const limit = HIGH_CREDIT_LIMIT + 1 + (Date.now() % 1_000_000);
  rows.push([warned, 'Imported high', 'Retail', limit]);
  await writeWorkbook(file, 'Customers', ['Code', 'Name', 'CustomerType', 'CreditLimit'], rows);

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
  return { job, chunkLast: code(CHUNK_ROWS), warned, limit };
}

/**
 * A customer's stored credit limit, read through the tenant's API.
 *
 * @param page - A page of the signed-in context.
 * @param lang - The project's language.
 * @param code - The customer's code.
 * @returns The limit, or `null` when no customer has the code.
 */
async function storedLimit(page: Page, lang: AcmeLanguage, code: string): Promise<number | null> {
  const response = await callWeb(
    page.context(),
    'customers/query',
    { select: 'CreditLimit', filters: [`Code = '${code}'`], take: 1 },
    IMPORTS_TENANTS[lang].id,
  );
  const body = (await response.json()) as { readonly rows?: { readonly rows: [unknown][] } };
  const row = body.rows?.rows[0];
  return row === undefined ? null : Number(row[0]);
}

test.describe('an import paused on a warning in its second chunk', () => {
  // One flow at a time: both import as one principal, whose notices toast on every page of it.
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page, lang }) => {
    // Each flow saves a whole chunk before it pauses, and then confirms or stops it.
    test.setTimeout(5 * 60_000);
    await openTenant(page, lang);
  });

  test('opens its Import page from its notice, which lists the warning at its row, and Confirm finishes it', async ({
    page,
    lang,
  }, testInfo) => {
    const words = PAUSED_TEXT[lang];
    const tenant = IMPORTS_TENANTS[lang].id;
    const paused = await startPausingImport(
      page,
      lang,
      'confirm',
      testInfo.outputPath('confirm.xlsx'),
    );

    // --- The job's notice toasts once its second chunk waits; its action opens the import's page ---
    const notice = toasts(page).filter({ hasText: words.notice });
    await expect(notice).toBeVisible({ timeout: 3 * 60_000 });
    await notice.locator('.tm-toast__action', { hasText: words.view }).click();
    await expect(page).toHaveURL(
      new RegExp(`/${tenant}/imports/${String(paused.job.resourceId)}$`),
    );

    // --- The page says the import waits, and lists the warning at its sheet and row, in Acme's words ---
    await expect(page.locator('[data-tm-import-pending]')).toBeVisible();
    const warnings = page.locator('tm-import-result-view tbody tr');
    await expect(warnings).toHaveCount(1);
    await expect(warnings.locator('.tm-import-result-view__row')).toHaveText(
      String(CHUNK_ROWS + 2),
    );
    await expect(warnings.locator('td').last()).toHaveText(words.warning);

    // --- Confirm: the job resumes with the warning confirmed and finishes, the warned row saved ---
    const confirmed = page.waitForResponse((response) => isPost(response, tenant, 'jobs/confirm'));
    await page.locator('[data-tm-import-confirm]').click();
    expect((await confirmed).ok(), 'the confirmation').toBe(true);
    await expect(page.locator('[data-tm-import-counts]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-tm-import-pending]')).toHaveCount(0);
    expect(await storedLimit(page, lang, paused.warned)).toBe(paused.limit);
  });

  test('stops from its Import page, which then says it stopped and lists the rows its first chunk saved', async ({
    page,
    lang,
  }, testInfo) => {
    const words = PAUSED_TEXT[lang];
    const tenant = IMPORTS_TENANTS[lang].id;
    const paused = await startPausingImport(page, lang, 'stop', testInfo.outputPath('stop.xlsx'));

    // --- The import's page follows its job until the second chunk waits ---
    await page.goto(`/${tenant}/imports/${String(paused.job.resourceId)}`);
    await expect(page.locator('[data-tm-import-pending]')).toBeVisible({ timeout: 3 * 60_000 });

    // --- Stop asks first; confirmed, the job stops, and the page says so with the rows saved ---
    await page.locator('[data-tm-import-stop]').click();
    const cancelled = page.waitForResponse((response) => isPost(response, tenant, 'jobs/cancel'));
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: words.stop, exact: true })
      .click();
    expect((await cancelled).ok(), 'the stop').toBe(true);
    await expect(page.locator('[data-tm-import-stopped]')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('[data-tm-import-pending]')).toHaveCount(0);
    await expect(page.locator('[data-tm-import-committed]')).toHaveCount(1);

    // --- The first chunk was saved, to its last row, and nothing after it: the warned row was never written ---
    expect(await storedLimit(page, lang, paused.chunkLast)).toBe(1000);
    expect(await storedLimit(page, lang, paused.warned)).toBeNull();
  });
});
