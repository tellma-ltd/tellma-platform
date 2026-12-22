// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, removeWebLocks, test } from '../support/acme';
import { BIDI_CONTROLS, gridRows, settleSearch } from '../support/entity';
import { pressUntilFocused, searchField } from '../support/search';
import { exportByMenu, TRANSFER_TEXT } from '../support/transfer';
import { isDateFormat, readWorkbookCells, readWorkbookParts } from '../support/workbook';

// Bidi-free text (spec 0024 §14): no text the app writes holds a
// bidirectional control character; direction comes from markup. Both
// projects run it, so the Arabic one checks the texts in Arabic: a date and
// a grid range copied from a grid, and every part of the grid's export,
// among them. The export stores a Gregorian date as a serial number, which
// Excel shows through its style's number format code, so the codes are
// checked with the cells. A copied display name is display-name-bidi.spec.ts's.

/** Any digit, Latin or Arabic-Indic, as a date in either language writes it. */
const DIGIT = /[0-9٠-٩]/u;

/**
 * Presses the copy shortcut and reads what it put on the clipboard.
 *
 * @param page - The page, with what to copy focused or selected.
 * @returns The clipboard's text.
 */
async function copy(page: Page): Promise<string> {
  await page.keyboard.press('ControlOrMeta+C');
  return page.evaluate(() => navigator.clipboard.readText());
}

test.describe('bidi-free', () => {
  test('the boot page and its title hold no bidirectional control character', async ({ page }) => {
    await removeWebLocks(page.context());

    await page.goto('/1');

    const main = page.locator('main.tm-boot-page');
    await expect(main).toBeVisible();
    expect(await main.innerText()).not.toMatch(BIDI_CONTROLS);
    expect(await page.title()).not.toMatch(BIDI_CONTROLS);
  });

  test('the signed-out page and its title hold no bidirectional control character', async ({
    page,
  }) => {
    await page.goto('/signed-out');

    const main = page.locator('main:has(.tm-signed-out-page)');
    await expect(main).toBeVisible();
    expect(await main.innerText()).not.toMatch(BIDI_CONTROLS);
    expect(await page.title()).not.toMatch(BIDI_CONTROLS);
  });

  test('a tenant page title holds no bidirectional control character', async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await expect.poll(() => page.title()).toContain('·');
    expect(await page.title()).not.toMatch(BIDI_CONTROLS);
  });

  test('a copied date and grid range and an exported cell hold no bidirectional control character', async ({
    page,
    cast,
    lang,
  }, testInfo) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the grid's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await settleSearch(page, 'sales-invoices', () =>
      page.goto('/1/sales-invoices?cols=SerialNumber,PostingDate'),
    );
    await expect(gridRows(page).nth(2)).toBeVisible();

    // --- A date: the keyboard reaches the first row's PostingDate cell, which is copied alone ---
    // A click on a row opens its details page: Tab from the search field into the results, then
    // along the row to its second column.
    await searchField(page).focus();
    await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
    const along = lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
    await pressUntilFocused(page, along, 'tm-search-host [role="gridcell"][data-col="1"]');
    const date = await copy(page);
    expect(date).toMatch(DIGIT);
    expect(date).not.toMatch(BIDI_CONTROLS);

    // --- A range: both columns of three rows, by Shift and the arrows ---
    await page.keyboard.press(lang === 'ar' ? 'Shift+ArrowRight' : 'Shift+ArrowLeft');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    const range = await copy(page);
    const lines = range.split(/\r?\n/u).filter((line) => line !== '');
    expect(lines, range).toHaveLength(3);
    for (const line of lines) {
      expect(line.split('\t'), line).toHaveLength(2);
    }
    expect(range).not.toMatch(BIDI_CONTROLS);

    // --- The grid's export: its posting dates are dates, each shown through a date format ---
    const download = await exportByMenu(page, TRANSFER_TEXT[lang].exportGrid);
    expect(await download.failure()).toBeNull();
    const file = testInfo.outputPath('sales-invoices.xlsx');
    await download.saveAs(file);
    const dates = (await readWorkbookCells(file)).filter(
      (cell) => cell.numeric && isDateFormat(cell.format),
    );
    expect(dates.length, 'the date cells').toBeGreaterThanOrEqual(3);
    for (const date of dates) {
      // A serial number of a day in this century: 36526 is 1 January 2000.
      expect(Number(date.value), date.ref).toBeGreaterThan(36526);
    }

    // --- Every part of it, the date formats among them: no text node or attribute holds a control ---
    const marked = [...(await readWorkbookParts(file))].flatMap(([name, texts]) =>
      texts
        .filter((text) => BIDI_CONTROLS.test(text))
        .map((text) => `${name}: ${JSON.stringify(text)}`),
    );
    expect(marked).toEqual([]);
  });
});
