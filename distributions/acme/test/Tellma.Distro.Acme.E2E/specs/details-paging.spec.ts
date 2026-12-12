// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Page } from '@playwright/test';

import { expect, test } from '../support/acme';
import {
  arabicDigits,
  DETAILS,
  DETAILS_TEXT,
  firstRow,
  invoiceId,
  landed,
  openTenant,
  pagerPosition,
} from '../support/details';
import { gridRows, settleRead } from '../support/search';

// Moving between records on the details page against the real server:
// paging across the search page's edge reads the next page and lands on its
// first record, each step pushing a history entry, so Back walks the
// records again and then returns to the list (spec 0031 §12.2); and a
// child-row deep link (`?child=Lines:<id>`) opens the invoice's Lines tab,
// flashes the line and says so in the page's polite region (spec 0031 §14).

/** The flashed grid row, as the grid marks it while its flash runs. */
const FLASHED_ROW = '.tm-grid__row--flash';

/**
 * Records, in every document of the context, whether a grid row ever
 * flashed, however briefly: the flash is a class that comes and goes.
 *
 * @param context - The context.
 * @returns A promise that settles once the recording is installed.
 */
async function recordFlash(context: BrowserContext): Promise<void> {
  await context.addInitScript((selector) => {
    const probe = window as { __acmeFlashed?: boolean };
    new MutationObserver(() => {
      if (document.querySelector(selector) !== null) {
        probe.__acmeFlashed = true;
      }
    }).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
  }, FLASHED_ROW);
}

/**
 * Whether a grid row of the page's current document ever flashed.
 *
 * @param page - The page.
 * @returns True when one did.
 */
function flashed(page: Page): Promise<boolean> {
  return page.evaluate(() => (window as { __acmeFlashed?: boolean }).__acmeFlashed === true);
}

test.describe('details paging', () => {
  test('pages across the search page’s edge, then Back walks the records and returns to the list', async ({
    page,
    cast,
  }) => {
    await openTenant(page, cast.user);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Each position is polled before the page is checked at rest: right after a step the previous
    // record can still be at rest, so a one-shot read may come before the pager moves.
    // --- The last customer of the search page's first page ---
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    const list = page.url();
    const rows = await gridRows(page).count();
    await gridRows(page)
      .nth(rows - 1)
      .click();
    await expect(page.locator(DETAILS.next)).toBeVisible();
    await expect.poll(() => pagerPosition(page)).toBe(rows);
    await landed(page);
    const last = page.url();

    // --- Next crosses the edge: the next page's first record, one history entry on ---
    await page.locator(DETAILS.next).click();
    await expect(page).not.toHaveURL(last);
    await expect.poll(() => pagerPosition(page)).toBe(rows + 1);
    await landed(page);
    const crossed = page.url();

    // --- And one more within the new page ---
    await page.locator(DETAILS.next).click();
    await expect(page).not.toHaveURL(crossed);
    await expect.poll(() => pagerPosition(page)).toBe(rows + 2);
    await landed(page);

    // --- Back walks the records, across the edge again, then returns to the list ---
    await page.goBack();
    await expect(page).toHaveURL(crossed);
    await expect.poll(() => pagerPosition(page)).toBe(rows + 1);
    await landed(page);
    await page.goBack();
    await expect(page).toHaveURL(last);
    await expect.poll(() => pagerPosition(page)).toBe(rows);
    await landed(page);
    await page.goBack();
    await expect(page).toHaveURL(list);
    await expect(gridRows(page)).toHaveCount(rows);
  });

  test('a child-row link opens the Lines tab, flashes the line and says so', async ({
    page,
    cast,
    lang,
  }) => {
    const text = DETAILS_TEXT[lang];
    await recordFlash(page.context());
    const client = await openTenant(page, cast.user);
    const id = await invoiceId(page, client, 9);
    const [line] = (await firstRow(
      page,
      client,
      'sales-invoice-lines',
      'Id',
      `InvoiceId = ${id}`,
    )) as [number];

    await page.goto(`/1/sales-invoices/${id}?child=Lines:${line}`);
    await landed(page);

    // --- The Lines tab is the one shown, its line flashed, and the polite region names it ---
    await expect(page.getByRole('tab', { name: new RegExp(`^${text.lines}`) })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    // Known gap (spec 0031 §14): a line with no name of its own is named by its id, which Arabic
    // writes in Arabic-Indic digits; the page compares that name with the id in Latin digits, so
    // in Arabic it announces the bare name where it means "Showing line <id>". Fails once fixed.
    if (lang === 'ar') {
      await expect(
        page.locator(DETAILS.live),
        'known gap: Arabic names a nameless line by its id, not as the line',
      ).toHaveText(`عرض ${arabicDigits(line)}`);
    } else {
      await expect(page.locator(DETAILS.live)).toHaveText(text.showingLine(line));
    }
    await expect.poll(() => flashed(page)).toBe(true);
  });
});
