// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, test as base, expect } from '../support/acme';
import { attentionButton, attentionPanel, toasts } from '../support/attention';
import { cellOf, gridRows, settled, settleRead } from '../support/search';
import { closeHeld, holdPreferenceWrites, storeLanguage } from '../support/shell';
import { type LockedTable, type TableLock, lockTable } from '../support/table-lock';
import { callWeb, watchHub } from '../support/tabs';
import { JOBS_TENANTS } from '../support/tenant-jobs';
import {
  type ImportedCustomer,
  IMPORT_CHUNK_ROWS,
  isPost,
  startBackgroundExport,
  startChunkedImport,
  storedCreditLimit,
  TRANSFER_TEXT,
} from '../support/transfer';

// The bell's jobs and notifications against the real server (spec 0028 §6,
// §8.4, §12). Each flow starts from an export or an import that runs in the
// background from the customers' search page, whose notices
// (`core.export.ready`, the job notices) are the rows the bell, its toasts
// and the Notifications page act on.
//
// The first flows run as the editor in the sandbox, which keeps their notices
// off the live tenant's flows. The others run in a tenant and an inbox of
// their own, one per project, one flow after another. A sample export or
// import ends within moments of its start, so a flow that acts on a running
// job locks the table the job writes next (support/table-lock.ts): the job
// stands still there, running, until the flow stops it or lets it go. A flow
// that reads one notice's read state counts on no other notice reaching the
// inbox. An import that pauses on a warning, whose notice opens its Import
// page, is import-confirmation.spec.ts's, in a tenant of its own too.

/** What the flows of a running job and of the Notifications page match, in a project's language. */
interface JobsText {
  /** Stop, on a job's row, and in the question it asks of an export. */
  readonly stop: string;
  /** The button that stops the job in the question Stop asks of an import. */
  readonly stopImport: string;
  /** The question Stop asks of an import. */
  readonly stopImportTitle: RegExp;
  /** The line of a job asked to stop. */
  readonly stopping: string;
  /** The Notifications page's Mark as read, for the selected rows. */
  readonly markRead: string;
  /** The Notifications page's Clear, for the selected rows, and its question's button. */
  readonly clear: string;
}

/** The texts in each language, as the platform's strings word them; an Arabic question takes either gender's form. */
const JOBS_TEXT: Readonly<Record<AcmeLanguage, JobsText>> = {
  en: {
    stop: 'Stop',
    stopImport: 'Stop import',
    stopImportTitle: /^Stop this import\?$/u,
    stopping: 'Stopping…',
    markRead: 'Mark as read',
    clear: 'Clear',
  },
  ar: {
    stop: 'إيقاف',
    stopImport: 'إيقاف الاستيراد',
    stopImportTitle: /^هل (?:تريد|تريدين) إيقاف هذا الاستيراد؟$/u,
    stopping: 'جارٍ الإيقاف…',
    markRead: 'تعليم كمقروء',
    clear: 'مسح',
  },
};

/** The sample customer whose one row a flow exports: enough for a job and its notice. */
const EXPORTED = 'C-050';

/**
 * How long a save that waits on a lock is sure to wait: 5 s less than the
 * 30 s after which it gives up and its job starts over later, which nothing
 * ends sooner, a stop included.
 */
const HELD_MS = 25_000;

/**
 * How long a job may take to leave once asked to stop. The worker reads the
 * request at its next renewal of the job's lease, two minutes apart, or when
 * the job's write gives up on the lock after its 30 s timeout and the job is
 * claimed again, up to 30 s later and a poll after that.
 */
const STOP_MS = 150_000;

/** What a flow that waits for a job to stop may take besides: its pages, its jobs' starts and its other waits. */
const FLOW_MS = 90_000;

/**
 * How long a new job's progress may take to reach an open bell. The bell's
 * own poll runs a minute after its last read, so what comes sooner came with
 * an event of the job.
 */
const LIVE_MS = 30_000;

/** A notice of the user's inbox, as the server stores it. */
interface StoredNotice {
  /** Its id. */
  readonly id: number;
  /** Whether it was read. */
  readonly read: boolean;
}

/** What the flows of a tenant of their own work with. */
interface JobsDesk {
  /** The tenant's id. */
  readonly tenant: number;
  /**
   * Locks one of the tenant's tables for writers; the flow's end releases it, however the flow ends.
   *
   * @param table - The table.
   * @returns The lock, held.
   */
  lock(table: LockedTable): Promise<TableLock>;
}

/**
 * The ids of the user's jobs that have not ended, as the inbox's summary lists them.
 *
 * @param context - The signed-in context.
 * @param tenant - The tenant's id.
 * @returns The ids.
 */
async function runningJobs(context: BrowserContext, tenant: number): Promise<number[]> {
  const summary = (await (await callWeb(context, 'inbox/summary', {}, tenant)).json()) as {
    readonly running: readonly { readonly id: number }[];
  };
  return summary.running.map((job) => job.id);
}

/**
 * The notices the server holds for the user, newest first.
 *
 * @param context - The signed-in context.
 * @param tenant - The tenant's id.
 * @returns The notices.
 */
async function storedNotices(context: BrowserContext, tenant: number): Promise<StoredNotice[]> {
  const response = await callWeb(
    context,
    'notifications/query',
    { select: 'Id, ReadAt', orderBy: 'CreatedAt desc, Id desc', take: 50 },
    tenant,
  );
  const body = (await response.json()) as {
    readonly rows?: { readonly rows: readonly [number, unknown][] };
  };
  return (body.rows?.rows ?? []).map(([id, readAt]) => ({
    id,
    read: readAt !== null && readAt !== undefined,
  }));
}

/**
 * A job's status, as the server stores it.
 *
 * @param context - The signed-in context.
 * @param tenant - The tenant's id.
 * @param id - The job's id.
 * @returns The status.
 */
async function jobStatus(context: BrowserContext, tenant: number, id: number): Promise<unknown> {
  const response = await callWeb(
    context,
    'jobs/query',
    { select: 'Status', filters: [`Id = ${id}`], take: 1 },
    tenant,
  );
  const body = (await response.json()) as { readonly rows?: { readonly rows: [unknown][] } };
  return body.rows?.rows[0]?.[0];
}

const test = base.extend<{
  /** The flow's own tenant, signed in, with an empty inbox; at the end its locks are released and no job of its own still runs. */
  readonly jobs: JobsDesk;
}>({
  // The time is the fixture's own: its sign-in takes none of a flow's, and its end, which may wait
  // for a job to stop, is not cut short by a flow that used up its own.
  jobs: [
    async ({ page, lang }, use) => {
      const { id: tenant, admin } = JOBS_TENANTS[lang];
      const context = page.context();
      const locks: TableLock[] = [];

      // --- The tenant, in the project's language, its inbox empty ---
      await signInAs(page, admin);
      await storeLanguage(page, lang, tenant);
      await callWeb(context, 'inbox/read-all', {}, tenant);
      await callWeb(context, 'inbox/clear-read', {}, tenant);
      await warmUp(page, `/${tenant}`);

      await use({
        tenant,
        lock: async (table) => {
          const lock = await lockTable(tenant, table);
          locks.push(lock);
          return lock;
        },
      });

      // --- Nothing of the flow's still runs: a failed flow's job is let go, asked to stop, and seen to end ---
      // A lock whose process failed fails the flow, after the jobs have ended: the next flow counts on it.
      try {
        await Promise.all(locks.map((lock) => lock.release()));
      } finally {
        const left = await runningJobs(context, tenant);
        if (left.length > 0) {
          await callWeb(context, 'jobs/cancel', { ids: left }, tenant);
          await expect
            .poll(() => runningJobs(context, tenant), { message: 'no job left', timeout: STOP_MS })
            .toEqual([]);
        }
      }
    },
    { timeout: STOP_MS + FLOW_MS },
  ],
});

/**
 * Starts a background export of the one sample customer past the page, which
 * stays as it is.
 *
 * @param context - The signed-in context.
 * @param tenant - The tenant's id.
 * @returns The job's id.
 */
async function startExport(context: BrowserContext, tenant: number): Promise<number> {
  const started = await callWeb(
    context,
    'customers/export/start',
    { columns: [{ expression: 'Code' }], filters: [`Code = '${EXPORTED}'`] },
    tenant,
  );
  return ((await started.json()) as { readonly jobId: number }).jobId;
}

/**
 * Opens the bell's panel with a click.
 *
 * @param page - The page.
 * @returns The panel.
 */
async function openBell(page: Page): Promise<Locator> {
  await attentionButton(page, 'bell').click();
  const panel = attentionPanel(page, 'bell');
  await expect(panel).toBeVisible();
  return panel;
}

/**
 * Presses Stop on a job's row in the bell, reads its question and confirms
 * it, and waits until the server has the request and the row says so.
 *
 * @param page - The page.
 * @param row - The job's row.
 * @param tenant - The tenant's id.
 * @param words - The texts in the project's language.
 * @param confirm - The question's button that stops the job.
 * @param title - The question's title, where the flow reads it.
 */
async function stopFromBell(
  page: Page,
  row: Locator,
  tenant: number,
  words: JobsText,
  confirm: string,
  title?: RegExp,
): Promise<void> {
  // The row's Stop shows on hover.
  const stop = row.getByRole('button', { name: words.stop, exact: true });
  await row.hover();
  await stop.click();
  const question = page.getByRole('alertdialog');
  await expect(question).toBeVisible();
  if (title !== undefined) {
    await expect(question.getByRole('heading')).toHaveText(title);
  }
  // Nothing is asked of the server before the answer: the row still runs.
  await expect(row.locator('.tm-attention-row__line')).not.toHaveText(words.stopping);
  const cancelled = page.waitForResponse((response) => isPost(response, tenant, 'jobs/cancel'));
  await question.getByRole('button', { name: confirm, exact: true }).click();
  expect((await cancelled).ok(), 'the stop').toBe(true);
  await expect(row.locator('.tm-attention-row__line')).toHaveText(words.stopping);
  await expect(stop).toHaveCount(0);
}

test.describe('the bell, its jobs and its notifications', () => {
  test.beforeEach(async ({ page, cast }) => {
    // The editor reads the customers in both tenants; the sandbox holds the flows' jobs and notices.
    await signInAs(page, cast.editor);
    await warmUp(page, '/1');
  });

  // --- An export started from a search page (spec 0019 §5, spec 0030 §13) ---
  test('Track opens the export job page, which reaches Succeeded with no click and links the export', async ({
    page,
    lang,
  }) => {
    const words = TRANSFER_TEXT[lang];
    const job = await startBackgroundExport(page, lang);

    // --- The start's toast tracks the job on its page ---
    await toasts(page)
      .filter({ hasText: words.started })
      .getByRole('button', { name: words.track, exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/2/jobs/${job.jobId}$`));
    // A busy host may still run the job as the page lands: the job's event moves the page on, and
    // its 30 s poll bounds the wait should the event be lost.
    await expect(page.locator('.tm-job-details__status tm-badge')).toHaveText(words.succeeded, {
      timeout: 35_000,
    });

    // --- The page links the export the job wrote, whose page downloads it ---
    const owner = page.locator('.tm-job-details__owner a');
    await expect(owner).toBeVisible();
    await owner.click();
    await expect(page).toHaveURL(/\/2\/exports\/\d+$/);
    await expect(page.locator('[data-tm-export-download]')).toBeVisible();
  });
  test('core.export.ready downloads the export from its toast', async ({ page, lang }) => {
    const words = TRANSFER_TEXT[lang];
    await startBackgroundExport(page, lang);

    // --- The ready notice toasts on the page that started it, and its action downloads the file ---
    // Another flow's export may toast on this page too: each ready toast downloads its own export.
    const ready = toasts(page).filter({ hasText: words.exportReady }).first();
    // A busy host may take a while to run the job; the notice toasts the moment it is raised.
    await expect(ready).toBeVisible({ timeout: 30_000 });
    const download = page.waitForEvent('download');
    await ready.getByRole('button', { name: words.download, exact: true }).click();
    expect(await (await download).failure()).toBeNull();
    expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);
  });
});

test.describe('the bell, its jobs and its notifications, in a tenant and an inbox of their own', () => {
  // One flow at a time in the project's tenant: a lock would hold another flow's jobs, and every
  // notice reaches the one inbox. A flow that fails leaves the others to run.
  test.describe.configure({ mode: 'default' });

  // --- A running export (spec 0019 §5, spec 0028 §6.2) ---
  test('an export shows live progress in the bell and stops from it', async ({
    page,
    lang,
    jobs,
  }) => {
    test.setTimeout(STOP_MS + FLOW_MS);
    const words = JOBS_TEXT[lang];
    const { tenant } = jobs;

    // --- The bell is open on an empty inbox, its hub connected and its own read answered ---
    const hub = watchHub(page, tenant);
    await page.goto(`/${tenant}`);
    await expect.poll(() => hub.connected(), { message: 'the hub connected' }).toBe(true);
    const read = page.waitForResponse((response) => isPost(response, tenant, 'inbox/summary'));
    const panel = await openBell(page);
    expect((await read).ok(), "the bell's read").toBe(true);
    await expect(panel.locator('.tm-attention-panel__job')).toHaveCount(0);

    // --- The export starts past the page, writes its workbook, reports it, and waits to keep the file ---
    const lock = await jobs.lock('core.Blobs');
    const job = await startExport(page.context(), tenant);
    const row = panel.locator(`.tm-attention-panel__job[data-tm-id="${job}"]`);
    // The one page of rows is written, and the job is not done: its most before it ends. The page
    // did not start the job, reads nothing by itself this soon and never reloads, so the row and
    // its progress came to it live.
    await expect(row.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '99', {
      timeout: LIVE_MS,
    });
    await expect(row.locator('.tm-attention-panel__percent')).toHaveText(/\S/);
    await lock.awaited();

    // --- Stop, with the file still not kept: the job leaves the bell, stopped ---
    await stopFromBell(page, row, tenant, words, words.stop);
    await expect(row).toHaveCount(0, { timeout: STOP_MS });
    expect(await jobStatus(page.context(), tenant, job)).toBe('Cancelled');

    // --- The stop ended it, not the lock's end, so nothing was exported and no notice says so ---
    await lock.release();
    expect(await storedNotices(page.context(), tenant)).toEqual([]);
  });

  // --- A running import (spec 0019 §12.6, spec 0028 §6.2, spec 0032 §11) ---
  test('an import stopped from the bell asks first, and its Import page shows the stopped outcome', async ({
    page,
    lang,
    jobs,
  }, testInfo) => {
    test.setTimeout(STOP_MS + FLOW_MS);
    const words = JOBS_TEXT[lang];
    const { tenant } = jobs;

    // --- One more customer than a chunk holds, so a stop in the first chunk leaves the last row out ---
    // The credit limit is new on each run, so what a run saved is told from an earlier run's rows.
    const limit = 1 + (Date.now() % 1_000_000);
    const code = (n: number): string => `JOB-${lang.toUpperCase()}-${String(n).padStart(5, '0')}`;
    const customers = Array.from({ length: IMPORT_CHUNK_ROWS + 1 }, (_, n): ImportedCustomer => [
      code(n + 1),
      `Imported ${n + 1}`,
      'Retail',
      limit,
    ]);

    // --- The chunk's save holds the user's own row until it ends, so none of the page's preferences is written ---
    // A write of one would wait for the save, and the user's every later request, Stop's among
    // them, would wait behind that write. The other writer of that row is a request that stamps the
    // user's last activity, once a minute by default; the suite's host leaves that to a user's first.
    await holdPreferenceWrites(page);
    const lock = await jobs.lock('acme.Customers');
    const file = testInfo.outputPath('stop.xlsx');
    const job = await startChunkedImport(page, lang, tenant, file, customers);

    // --- The first chunk waits to save: the bell lists the import as one still to finish ---
    const held = lock.awaited().then(() => Date.now());
    held.catch(() => undefined); // Reported where the flow waits for it, below.
    const panel = await openBell(page);
    const row = panel.locator(`.tm-attention-panel__job[data-tm-id="${job.jobId}"]`);
    await expect(row.getByRole('progressbar')).toBeVisible();
    const heldAt = await held;

    // --- Stop asks first, in an import's words; confirmed, the row says it is stopping ---
    await stopFromBell(page, row, tenant, words, words.stopImport, words.stopImportTitle);

    // --- The worker reads the request at its next renewal, which another job's progress brings at once ---
    // A renewal carries every job of the tenant the worker runs. An export only reads the
    // customers, so the lock never holds it: once it has ended, the request has been read. It
    // starts past the page and may take what is left of the time the chunk's save waits: a flow
    // slower than that fails here, not on an import that started over with nothing saved.
    const other = await startExport(page.context(), tenant);
    await expect
      .poll(() => jobStatus(page.context(), tenant, other), {
        message: 'the stop is read while the save still waits',
        timeout: Math.max(heldAt + HELD_MS - Date.now(), 1),
      })
      .toBe('Succeeded');

    // --- Let go, the chunk being saved is saved, and the import stops before the next ---
    await lock.release();
    await expect(row).toHaveCount(0, { timeout: STOP_MS });
    expect(await jobStatus(page.context(), tenant, job.jobId)).toBe('Cancelled');

    // --- Its page says it stopped, and lists the rows it saved ---
    await page.goto(`/${tenant}/imports/${String(job.resourceId)}`);
    await expect(page.locator('[data-tm-import-stopped]')).toBeVisible();
    await expect(page.locator('[data-tm-import-committed]')).toHaveCount(1);
    expect(await storedCreditLimit(page.context(), tenant, code(IMPORT_CHUNK_ROWS))).toBe(limit);
    expect(await storedCreditLimit(page.context(), tenant, code(IMPORT_CHUNK_ROWS + 1))).not.toBe(
      limit,
    );
    await closeHeld(page, tenant);
  });

  // --- Notices, which the flow's own exports alone raise (spec 0019 §7, spec 0028 §6.4, §10.2) ---
  test('a bell row opened in a new tab is marked read', async ({ page, lang, jobs }) => {
    // Its waits for a job and for a new tab may together take longer than one test's time.
    test.slow();
    const { tenant } = jobs;
    await startBackgroundExport(page, lang, { tenant, search: EXPORTED });

    // --- The notice reaches the open panel, unread ---
    const panel = await openBell(page);
    const row = panel.locator('.tm-attention-panel__notice');
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await expect(row).toHaveClass(/tm-attention-panel__notice--unread/);
    const address = page.url();

    // --- A click that opens a new tab is the browser's: the tab lands on the export the notice names ---
    const opened = page.context().waitForEvent('page');
    await row.locator('.tm-attention-panel__link').click({ modifiers: ['ControlOrMeta'] });
    const tab = await opened;
    await expect(tab).toHaveURL(new RegExp(`/${tenant}/exports/\\d+$`), { timeout: 30_000 });
    // The worker answers a new tab's document before Playwright follows the tab, so its waits on
    // the tab's elements would wait for that answer: the flow polls what the tab shows instead.
    await expect.poll(() => tab.locator('[data-tm-export-download]').isVisible()).toBe(true);

    // --- The first tab stayed where it was, its panel open, and shows the row read ---
    await expect(row).toHaveCount(1);
    await expect(row).not.toHaveClass(/tm-attention-panel__notice--unread/);
    expect(page.url()).toBe(address);
    expect((await storedNotices(page.context(), tenant)).map((notice) => notice.read)).toEqual([
      true,
    ]);
    await tab.close();
  });

  test('Mark as read and Clear act on a selection of the Notifications page', async ({
    page,
    lang,
    jobs,
  }) => {
    // Its three exports, one after another, may together take longer than one test's time.
    test.slow();
    const words = JOBS_TEXT[lang];
    const { tenant } = jobs;
    const context = page.context();

    // --- Three notices, one per export, each raised before the next export starts ---
    for (let count = 1; count <= 3; count++) {
      await startBackgroundExport(page, lang, { tenant, search: EXPORTED, opened: count > 1 });
      await expect
        .poll(async () => (await storedNotices(context, tenant)).length, { timeout: 30_000 })
        .toBe(count);
    }
    const [newest, middle, oldest] = await storedNotices(context, tenant);

    // --- The page lists them newest first, each unread ---
    await settleRead(page, 'notifications', () => page.goto(`/${tenant}/notifications?view=grid`));
    const rows = gridRows(page);
    await expect(rows).toHaveCount(3);
    const readAt = async (index: number): Promise<Locator> =>
      cellOf(page, rows.nth(index), 'ReadAt');
    for (const index of [0, 1, 2]) {
      await expect(await readAt(index)).toHaveText(/^\s*$/);
    }

    // --- Mark as read on the newest and the oldest: those two alone are read ---
    /** Selects the newest and the last row and chooses one of the selection's actions. */
    const act = async (last: number, action: string): Promise<void> => {
      for (const index of [0, last]) {
        await rows.nth(index).locator('[data-tm-checkcell] [role="checkbox"]').click();
      }
      await page.locator('tm-search-host [data-tm-selection-actions]').click();
      await page.getByRole('menuitem', { name: action, exact: true }).click();
    };
    await settleRead(page, 'notifications', () => act(2, words.markRead));
    await expect(await readAt(0)).toHaveText(/\S/);
    await expect(await readAt(1)).toHaveText(/^\s*$/);
    await expect(await readAt(2)).toHaveText(/\S/);
    expect(await storedNotices(context, tenant)).toEqual([
      { id: newest!.id, read: true },
      { id: middle!.id, read: false },
      { id: oldest!.id, read: true },
    ]);

    // --- Clear on the newest and the middle asks first, then leaves the oldest alone ---
    await act(1, words.clear);
    const question = page.getByRole('alertdialog');
    await expect(question).toBeVisible();
    await expect(rows).toHaveCount(3);
    await settleRead(page, 'notifications', () =>
      question.getByRole('button', { name: words.clear, exact: true }).click(),
    );
    await settled(page);
    await expect(rows).toHaveCount(1);
    expect(await storedNotices(context, tenant)).toEqual([{ id: oldest!.id, read: true }]);
  });
});
