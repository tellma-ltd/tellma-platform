// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { toasts } from '../support/attention';
import { gridRows, settleRead } from '../support/search';
import {
  IMPORT_CODES,
  TRANSFER_TEXT,
  exportButton,
  exportByMenu,
  importButton,
  importDialog,
  isPost,
} from '../support/transfer';

// The search page's Export and Import over the sample customers (spec 0030
// §13.2, §13.3): Export grid downloads the workbook under the name the
// server gives it, with the grid's columns as shown; an export the server
// refuses as over its row limit starts again in the background, whose job a
// toast announces; and in the sandbox tenant, a customer's own export for
// import imports again as an update, while a file that is no workbook shows
// the inspection's error and imports nothing. The update writes the
// customer's own values back, and each project imports a customer of its
// own.

test.describe('export and import', () => {
  test.beforeEach(async ({ page, cast }) => {
    // Export for import and Import need the customers' create-and-edit permission, which the
    // editor holds in both tenants and the Arabic project's user, a sales representative, lacks.
    await signInAs(page, cast.editor);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
  });

  test('Export grid downloads the workbook under the name the server gives it, with the columns as shown', async ({
    page,
    lang,
  }) => {
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid&cols=Code,Name'));
    await expect(gridRows(page).first()).toBeVisible();

    // --- The export's request carries the grid's columns; its answer is the file ---
    const exported = page.waitForResponse((response) => isPost(response, 1, 'customers/export'));
    const download = await exportByMenu(page, TRANSFER_TEXT[lang].exportGrid);
    const response = await exported;
    expect(response.ok(), `the export: ${response.status()}`).toBe(true);
    const body = response.request().postDataJSON() as { columns: { expression: string }[] };
    expect(body.columns.map((column) => column.expression)).toEqual(['Code', 'Name']);

    // --- The browser saves it under the server's name ---
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  });

  test("an export over the server's row limit starts again in the background, and a toast says so", async ({
    page,
    lang,
  }) => {
    // The server's refusal of a file too large for the tab, which a count that is stale or unknown lets
    // through, naming the background export as its remedy, as it does when the main sheet is over the cap.
    await page.context().route(
      (url) => url.pathname === '/2/api/web/customers/export',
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
    await settleRead(page, 'customers', () => page.goto('/2/customers?view=grid'));
    await expect(gridRows(page).first()).toBeVisible();

    // --- The same body goes to the server's background export start, which queues a job ---
    const refused = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/2/api/web/customers/export',
    );
    const started = page.waitForResponse((response) =>
      isPost(response, 2, 'customers/export/start'),
    );
    await exportButton(page).click();
    await page.getByRole('menuitem', { name: TRANSFER_TEXT[lang].exportGrid }).click();
    const sent = (await refused).postDataJSON() as unknown;
    const response = await started;
    expect(response.status(), 'the background export starts').toBe(202);
    expect(response.request().postDataJSON(), 'the start carries the refused body').toEqual(sent);
    expect(sent).toEqual(expect.objectContaining({ columns: expect.any(Array) }));

    // --- The answer names the queued job, and an export's start owns no row yet ---
    // The wire leaves null members out, so the row's id is absent rather than null.
    const accepted = (await response.json()) as { jobId?: unknown; resourceId?: unknown };
    expect(Number.isInteger(accepted.jobId), `the job id: ${String(accepted.jobId)}`).toBe(true);
    expect(accepted.jobId as number).toBeGreaterThan(0);
    expect(accepted.resourceId ?? null, 'no row of its own yet').toBeNull();
    // The toast itself: the stack's live region says the same words for a moment.
    await expect(toasts(page).filter({ hasText: TRANSFER_TEXT[lang].started })).toBeVisible();
  });

  test.describe('in the sandbox', () => {
    test("a customer's own export for import imports again as an update", async ({
      page,
      lang,
    }, testInfo) => {
      const code = IMPORT_CODES.mouse[lang];
      await settleRead(page, 'customers', () =>
        page.goto(`/2/customers?view=grid&q=${encodeURIComponent(code)}`),
      );
      await expect(gridRows(page)).toHaveCount(1);

      // --- Export for import downloads the customer's editable columns and contacts ---
      const download = await exportByMenu(page, TRANSFER_TEXT[lang].exportForImport);
      const file = testInfo.outputPath(`${code}.xlsx`);
      await download.saveAs(file);

      // --- Import opens the dialog; the file uploads and its check shows one row ---
      await importButton(page).click();
      const dialog = importDialog(page);
      await expect(dialog).toHaveAttribute('data-step', 'file');
      const inspected = page.waitForResponse((response) =>
        isPost(response, 2, 'customers/inspect-import'),
      );
      const chooser = page.waitForEvent('filechooser');
      await dialog.locator('tm-dropzone').click();
      await (await chooser).setFiles(file);
      const inspection = await inspected;
      expect(inspection.ok(), `the inspection: ${inspection.status()}`).toBe(true);
      // The main sheet holds the one customer; its contacts are rows of a child sheet. A sheet's
      // row count is a 64-bit integer, which the wire carries as a string.
      const plan = (await inspection.json()) as { sheets: { status: string; rows: string }[] };
      expect(plan.sheets.filter((sheet) => sheet.status === 'Parent')).toEqual([
        expect.objectContaining({ rows: '1' }),
      ]);
      await expect(dialog).toHaveAttribute('data-step', 'check');

      // --- As an update, the customer's own values go back unchanged ---
      await dialog.getByRole('radio', { name: TRANSFER_TEXT[lang].update }).check();
      await expect(dialog.locator('[data-tm-import-row-key]')).toBeVisible();
      const imported = page.waitForResponse((response) => isPost(response, 2, 'customers/import'));
      await dialog.locator('[data-tm-import-run]').click();
      const response = await imported;
      expect(response.ok(), `the import: ${response.status()}`).toBe(true);
      expect(await response.json()).toEqual(expect.objectContaining({ inserted: 0, updated: 1 }));

      // --- The result step shows the counts, and Done closes the dialog ---
      await expect(dialog).toHaveAttribute('data-step', 'result');
      await expect(dialog.locator('[data-tm-import-counts]')).toBeVisible();
      await dialog.locator('[data-tm-import-done]').click();
      await expect(dialog).toHaveCount(0);
    });

    test("a file that is no workbook shows the inspection's error, imports nothing, and another file may be chosen", async ({
      page,
    }) => {
      await settleRead(page, 'customers', () => page.goto('/2/customers?view=grid'));
      await expect(gridRows(page).first()).toBeVisible();
      let imports = 0;
      page.on('request', (request) => {
        if (request.method() === 'POST' && /\/customers\/import(\/start)?$/.test(request.url())) {
          imports++;
        }
      });

      await importButton(page).click();
      const dialog = importDialog(page);
      await expect(dialog).toHaveAttribute('data-step', 'file');
      const inspected = page.waitForResponse((response) =>
        isPost(response, 2, 'customers/inspect-import'),
      );
      const chooser = page.waitForEvent('filechooser');
      await dialog.locator('tm-dropzone').click();
      // A zip archive's signature, so the blob store keeps the declared workbook type, then no archive at all.
      await (
        await chooser
      ).setFiles({
        name: 'customers.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.concat([
          Buffer.from([0x50, 0x4b, 0x03, 0x04]),
          Buffer.from('not a workbook'),
        ]),
      });

      // --- The inspection refuses the file, and the result step lists its error ---
      expect((await inspected).status(), 'the inspection refuses the file').toBe(422);
      await expect(dialog).toHaveAttribute('data-step', 'result');
      await expect(dialog.locator('[data-tm-import-errors]')).toBeVisible();
      await expect(dialog.locator('[data-tm-import-table] tbody tr')).toHaveCount(1);
      expect(imports, 'no import ran').toBe(0);

      // --- Choose another file starts over at the file step; Cancel closes the dialog ---
      await dialog.locator('[data-tm-import-another]').click();
      await expect(dialog).toHaveAttribute('data-step', 'file');
      await dialog.locator('[data-tm-import-cancel]').click();
      await expect(dialog).toHaveCount(0);
    });
  });
});
