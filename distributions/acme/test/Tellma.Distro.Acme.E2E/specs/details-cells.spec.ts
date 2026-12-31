// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  DETAILS,
  DETAILS_TEXT,
  enterEdit,
  invoiceId,
  landed,
  openTenant,
} from '../support/details';

// An invoice line whose cell holds no value to save (spec 0031 §4.1, §8.1):
// an amount that is no number, which Save refuses from another tab and whose
// summary item goes to; and a center typed while the grid's editing code
// fails to load, alone, with its recovery's chunk or with the grid's deferred
// parts, which the grid loads again by itself and then looks up. No flow here
// saves, so every project shares one invoice.

/** The open invoice the flows edit, by serial number. */
const INVOICE = 9;

/** The compiled definition of the grid's status bar, which marks the chunk that holds its editing code. */
const EDITING_CODE = 'selectors:[["tm-grid-status-bar"]]';

/** The compiled definition of the grid's context menu, which marks the chunk of its deferred parts, the recovery's band among them. */
const DEFERRED_PARTS = 'selectors:[["tm-grid-context-menu"]]';

/** The compiled definition of the recovery, which marks its own chunk. */
const RECOVERY = 'selectors:[["tm-grid-recovery"]]';

/** The texts the flows match, in each language. */
const TEXT: Readonly<Record<AcmeLanguage, { amount: RegExp; discard: string; stalled: RegExp }>> = {
  en: { amount: /‘abc’ is not a valid/, discard: 'Discard', stalled: /The editor didn’t load/ },
  ar: { amount: /«abc» ليست قيمة/, discard: 'تجاهل', stalled: /تعذر تحميل المحرر/ },
};

/**
 * A cell of the invoice's lines.
 *
 * @param page - The page.
 * @param row - The row, from 0.
 * @param col - The column, from 0: Center, Description, Amount.
 * @returns The cell.
 */
function line(page: Page, row: number, col: number): Locator {
  return page.locator(`tm-child-grid [data-tm-cell][data-row="${row}"][data-col="${col}"]`);
}

test.describe('an invoice line that holds no value to save', () => {
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('refuses Save from another tab, and the summary goes to the cell', async ({
    page,
    cast,
    lang,
  }) => {
    const client = await openTenant(page, cast.admin);
    const id = await invoiceId(page, client, INVOICE);
    await page.goto(`/1/sales-invoices/${id}`);
    await landed(page);
    const saves: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/sales-invoices/save')) {
        saves.push(request.url());
      }
    });
    await enterEdit(page);
    await expect(page.locator('tm-child-grid .tm-grid__row--placeholder')).toBeVisible();

    // --- An amount that is no number ---
    await line(page, 0, 2).click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Enter');
    await expect(line(page, 0, 2)).toHaveClass(/tm-grid__cell--error/);

    // --- Save by its shortcut, from the other tab ---
    await page.getByRole('tab', { name: new RegExp(`^${DETAILS_TEXT[lang].attachments}`) }).click();
    await expect(line(page, 0, 2)).toBeHidden();
    await page.keyboard.press('ControlOrMeta+s');
    const summary = page.locator('tm-details-summary');
    await expect(summary.getByRole('button', { name: TEXT[lang].amount })).toBeVisible();
    expect(saves).toEqual([]);

    // --- Its item opens the tab and focuses the cell, its text still there ---
    await summary.getByRole('button', { name: TEXT[lang].amount }).click();
    await expect(line(page, 0, 2)).toBeFocused();
    await expect(line(page, 0, 2)).toHaveText('abc');
  });

  test.describe('while the editing code fails to load', () => {
    // The worker would answer the chunks from its cache, past the page's route.
    test.use({ serviceWorkers: 'block' });

    /**
     * Fails the chunk that holds the grid's editing code until told to stop.
     *
     * @param page - The page.
     * @param also - The mark of another chunk to fail with it.
     * @returns The queries of the requests for the editing code, how often the other chunk failed, and what ends the failure.
     */
    async function failEditingCode(
      page: Page,
      also?: string,
    ): Promise<{
      readonly asked: string[];
      readonly alsoFailed: () => number;
      readonly restore: () => void;
    }> {
      const asked: string[] = [];
      let failed = 0;
      let down = true;
      await page.route(/\/chunk-[^/]+\.js(?:\?.*)?$/, async (route) => {
        // The fetch may go out on a kept connection just as the host closes it for being idle, and die
        // with no answer. A second try, on another connection, gets the file.
        const response = await route.fetch({ maxRetries: 1 });
        const text = await response.text();
        const editing = text.includes(EDITING_CODE);
        if (editing) {
          asked.push(new URL(route.request().url()).search);
        }
        const other = also !== undefined && text.includes(also);
        if (down && (editing || other)) {
          failed += other ? 1 : 0;
          return route.abort('internetdisconnected');
        }
        return route.fulfill({ response });
      });
      return { asked, alsoFailed: () => failed, restore: () => (down = false) };
    }

    /**
     * Opens the invoice in edit mode and types a center into its first line.
     *
     * @param page - The page.
     * @param user - The principal.
     * @returns The cell and what it showed.
     */
    async function typeCenter(
      page: Page,
      user: string,
    ): Promise<{ readonly cell: Locator; readonly before: string }> {
      // The app starts cold here: `openTenant` waits for the service worker, which these tests block.
      await signInAs(page, user);
      const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
      await page.goto('/1');
      const client = (await call).headers()['tellma-client']!;
      const id = await invoiceId(page, client, INVOICE);
      await page.goto(`/1/sales-invoices/${id}`);
      // A cold start with every chunk passing through the route above can outlast the usual wait.
      await expect(page.locator(DETAILS.title)).toBeVisible({ timeout: 30_000 });
      await landed(page);
      await enterEdit(page);
      await expect(page.locator('tm-child-grid .tm-grid__row--placeholder')).toBeVisible();
      const cell = line(page, 0, 0);
      const before = (await cell.innerText()).trim();
      await cell.click();
      await page.keyboard.type('No such center');
      await page.keyboard.press('Enter');
      await expect(cell).toHaveText('No such center');
      return { cell, before };
    }

    test('the grid loads it again by itself, and looks the text up', async ({ page, cast }) => {
      const code = await failEditingCode(page);
      const { cell } = await typeCenter(page, cast.admin);
      await expect(page.locator('tm-grid-recovery')).toBeVisible();

      // --- The network is back: the next attempt gets the file, under a new address, with no reload ---
      code.restore();
      await expect(page.locator('tm-grid-status-bar')).toBeVisible({ timeout: 15_000 });
      expect(code.asked[0]).toBe('');
      expect(code.asked.at(-1)).toMatch(/^\?retry=\d+$/);
      await expect(cell).toHaveClass(/tm-grid__cell--error/);
      await expect(cell).toHaveText('No such center');
    });

    for (const [name, chunk] of [
      ["its recovery's chunk", RECOVERY],
      ['its deferred parts', DEFERRED_PARTS],
    ] as const) {
      test(`the grid finds its way back when ${name} failed too`, async ({ page, cast }) => {
        const code = await failEditingCode(page, chunk);
        const { cell } = await typeCenter(page, cast.admin);
        // --- Both files failed, and failed again while the text waits: it stays, and nothing can say so yet ---
        const failures = { editing: code.asked.length, other: code.alsoFailed() };
        await expect
          .poll(() => code.asked.length, { timeout: 20_000 })
          .toBeGreaterThan(failures.editing);
        await expect.poll(code.alsoFailed, { timeout: 20_000 }).toBeGreaterThan(failures.other);
        await expect(page.locator('tm-grid-recovery')).toHaveCount(0);
        await expect(cell).toHaveText('No such center');

        // --- The network is back: the grid loads both by itself and looks the text up ---
        code.restore();
        await expect(page.locator('tm-grid-status-bar')).toBeVisible({ timeout: 20_000 });
        await expect(cell).toHaveClass(/tm-grid__cell--error/);
        await expect(cell).toHaveText('No such center');
      });
    }

    test('once every attempt has failed, Discard puts the center back', async ({
      page,
      cast,
      lang,
    }) => {
      await failEditingCode(page);
      const { cell, before } = await typeCenter(page, cast.admin);
      const recovery = page.locator('tm-grid-recovery');
      await expect(recovery.getByRole('alert')).toHaveText(TEXT[lang].stalled, { timeout: 20_000 });
      await expect(cell).toHaveText('No such center');

      // --- Save still refuses the text ---
      await page.locator(DETAILS.save).click();
      await expect(page.locator('tm-details-summary')).toBeVisible();

      await recovery.getByRole('button', { name: TEXT[lang].discard }).click();
      await expect(cell).toHaveText(before);
      await expect(recovery.getByRole('alert')).toHaveCount(0);
    });
  });
});
