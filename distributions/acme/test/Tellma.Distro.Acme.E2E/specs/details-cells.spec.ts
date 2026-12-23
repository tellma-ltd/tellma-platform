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
// fails to load, alone or with the chunk of its recovery, which the grid
// loads again by itself and then looks up. No
// flow here saves, so every project shares one invoice.

/** The open invoice the flows edit, by serial number. */
const INVOICE = 9;

/** The compiled definition of the grid's status bar, which marks the chunk that holds its editing code. */
const EDITING_CODE = 'selectors:[["tm-grid-status-bar"]]';

/** The compiled definition of the grid's context menu, which marks the chunk that also holds the recovery's band. */
const DEFERRED_PARTS = 'selectors:[["tm-grid-context-menu"]]';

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
     * @returns The queries of the requests for the editing code, and what ends the failure.
     */
    async function failEditingCode(
      page: Page,
      also?: string,
    ): Promise<{ readonly asked: string[]; readonly restore: () => void }> {
      const asked: string[] = [];
      let down = true;
      await page.route(/\/chunk-[^/]+\.js(?:\?.*)?$/, async (route) => {
        const response = await route.fetch();
        const text = await response.text();
        const editing = text.includes(EDITING_CODE);
        if (editing) {
          asked.push(new URL(route.request().url()).search);
        }
        if (down && (editing || (also !== undefined && text.includes(also)))) {
          return route.abort('internetdisconnected');
        }
        return route.fulfill({ response });
      });
      return { asked, restore: () => (down = false) };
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

    test('the grid finds its way back when the chunk of its recovery failed too', async ({
      page,
      cast,
    }) => {
      const code = await failEditingCode(page, DEFERRED_PARTS);
      const { cell } = await typeCenter(page, cast.admin);
      // --- Neither file arrived: the text waits, and nothing can say so yet ---
      await expect(page.locator('tm-grid-recovery')).toHaveCount(0);

      // --- The network is back: the grid gets its deferred chunk by itself, whose recovery loads the code ---
      code.restore();
      await expect(page.locator('tm-grid-status-bar')).toBeVisible({ timeout: 20_000 });
      await expect(cell).toHaveClass(/tm-grid__cell--error/);
      await expect(cell).toHaveText('No such center');
    });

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
