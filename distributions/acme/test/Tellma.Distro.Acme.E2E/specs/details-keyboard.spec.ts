// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { blockServiceWorkerOffChromium, expect, test } from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_TEXT,
  enterEdit,
  field,
  firstRow,
  freshAmount,
  landed,
  openTenant,
} from '../support/details';
import { deleteIds, queryIds } from '../support/entity';
import { chooseMenuItem, pressUntilFocused } from '../support/search';

// The details page from the keyboard alone (spec 0031 §5.2, §8.1, §8.4,
// §9.1, §10.2, §18): F2 enters edit mode with focus on the first field; a
// field and a contact's grid cell take typed values; Mod+S saves, and focus
// returns to Edit; a 422 shows the summary, whose item takes focus to the
// field, and fixing it there marks the item Fixed; the concurrency dialog
// opens on its primary choice and Overwrite saves; and a new customer made
// from the keyboard is deleted through the Actions menu and its
// confirmation. The administrator of each project's language edits a
// customer of its own, so the projects run in parallel and again on a
// database a previous run kept.

/** A customer whose code the 422's duplicate takes: the seed's first. */
const TAKEN_CODE = 'C-001';

/**
 * Whether focus is inside an element.
 *
 * @param page - The page.
 * @param selector - The element.
 * @returns True when it is.
 */
function focusedIn(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((selector) => document.activeElement?.closest(selector) != null, selector);
}

/** The contacts grid's Mobile column's header, by language. */
const MOBILE = { en: 'Mobile', ar: 'الجوال' } as const;

/**
 * Moves focus from outside the contacts grid to its first row's cell in a
 * column: Tab into the grid, an arrow down to the first row, then arrows
 * along the row in the reading direction.
 *
 * @param page - The page, in edit mode, focus before the grid.
 * @param header - The column's header text.
 * @param rtl - Whether the page reads right to left.
 */
async function focusContactCell(page: Page, header: string, rtl: boolean): Promise<void> {
  const column = await page
    .locator('tm-child-grid [role="columnheader"]')
    .filter({ hasText: header })
    .first()
    .getAttribute('aria-colindex');
  await pressUntilFocused(page, 'Tab', 'tm-child-grid');
  await pressUntilFocused(page, 'ArrowDown', 'tm-child-grid [role="gridcell"]');
  await pressUntilFocused(
    page,
    rtl ? 'ArrowLeft' : 'ArrowRight',
    `tm-child-grid [role="gridcell"][aria-colindex="${column}"]`,
  );
}

/**
 * Presses Mod+S and waits for the save's answer.
 *
 * @param page - The page, in edit or create mode.
 * @returns The answer's status.
 */
async function saveByKey(page: Page): Promise<number> {
  const saved = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/customers/save'),
  );
  await page.keyboard.press('ControlOrMeta+s');
  return (await saved).status();
}

test.describe('details keyboard', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test('F2, a field and a grid cell, Mod+S, a 422 fixed from the summary and the conflict dialog', async ({
    page,
    cast,
    lang,
    text,
    newContext,
  }) => {
    const code = DETAILS_CUSTOMERS[lang].keyboard;
    const client = await openTenant(page, cast.admin);
    const id = await customerId(page, client, code);
    await page.goto(`/1/customers/${id}`);
    await landed(page);

    // --- F2: edit mode, focus on the first field ---
    await page.locator('body').focus();
    await page.keyboard.press('F2');
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await expect.poll(() => focusedIn(page, '[data-tm-field="Name"]')).toBe(true);

    // --- A field: the credit limit, typed over ---
    const limit = freshAmount();
    await pressUntilFocused(page, 'Tab', '[data-tm-field="CreditLimit"] input');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(String(limit));

    // --- A grid cell: the first contact's mobile number, typed over and committed ---
    const mobile = `+971 50 ${String(Date.now() % 10_000_000).padStart(7, '0')}`;
    await focusContactCell(page, MOBILE[lang], lang === 'ar');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(mobile);
    await page.keyboard.press('Enter');

    // --- Mod+S: saved, focus back on Edit ---
    expect(await saveByKey(page)).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeFocused();
    expect(
      Number((await firstRow(page, client, 'customers', 'CreditLimit', `Code = '${code}'`))[0]),
    ).toBe(limit);
    expect(
      (await firstRow(page, client, 'customer-contacts', 'Mobile', `Customer.Code = '${code}'`))[0],
    ).toBe(mobile);

    // --- A 422: another customer's code; the summary takes focus, its item takes focus to the field ---
    await page.keyboard.press('F2');
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await pressUntilFocused(page, 'Tab', '[data-tm-field="Code"] input');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(TAKEN_CODE);
    expect(await saveByKey(page)).toBe(422);
    const summary = page.locator('tm-details-summary');
    await expect(summary.locator('.tm-details-summary__heading')).toHaveText(
      DETAILS_TEXT[lang].fixOne,
    );
    await expect(summary.locator('.tm-details-summary__heading')).toBeFocused();
    // The summary opens expanded: Tab passes its toggle to the item's link.
    await expect(summary.locator('.tm-details-summary__list')).toBeVisible();
    await pressUntilFocused(page, 'Tab', '.tm-details-summary__link');
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedIn(page, '[data-tm-field="Code"]')).toBe(true);

    // --- Fixed there: the list, which closed as its item took focus away, says so once reopened; Mod+S saves ---
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(code);
    await pressUntilFocused(page, 'Shift+Tab', '.tm-details-summary__toggle');
    await page.keyboard.press('Enter');
    await expect(summary.locator('.tm-details-summary__fixed')).toContainText(
      DETAILS_TEXT[lang].fixed,
    );
    expect(await saveByKey(page)).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeFocused();

    // --- The conflict dialog: another context saves first; the dialog opens on its primary choice, and Overwrite saves ---
    await page.keyboard.press('F2');
    await expect(page.locator(DETAILS.save)).toBeVisible();
    const mine = freshAmount(1_000);
    await pressUntilFocused(page, 'Tab', '[data-tm-field="CreditLimit"] input');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(String(mine));
    const other = await (await newContext()).newPage();
    await openTenant(other, cast.admin);
    await other.goto(`/1/customers/${id}`);
    await landed(other);
    await enterEdit(other);
    await field(other, 'CreditLimit')
      .locator('input')
      .fill(String(freshAmount(2_000)));
    await other.locator(DETAILS.save).click();
    await expect(other.locator(DETAILS.edit)).toBeFocused();

    const conflict = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/save'),
    );
    await page.keyboard.press('ControlOrMeta+s');
    expect((await conflict).status()).toBe(409);
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(text.conflictTitle);
    await expect(dialog.getByRole('button', { name: text.reloadSaved })).toBeFocused();
    await pressUntilFocused(page, 'Tab', '[role="alertdialog"] button:not([disabled])');
    while (
      (await page.evaluate(() => document.activeElement?.textContent?.trim())) !== text.overwrite
    ) {
      await page.keyboard.press('Tab');
    }
    const overwrite = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/save'),
    );
    await page.keyboard.press('Enter');
    expect((await overwrite).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeFocused();
    expect(
      Number((await firstRow(page, client, 'customers', 'CreditLimit', `Code = '${code}'`))[0]),
    ).toBe(mine);
  });

  /** The customer the keyboard flow made, which the hook below deletes if the flow did not. */
  let made: { readonly client: string; readonly code: string } | undefined;

  // Runs before the page closes, even after a timeout, so a customer left behind never outlives the flow.
  test.afterEach(async ({ page }) => {
    if (made === undefined) {
      return;
    }
    const { client, code } = made;
    made = undefined;
    const left = await queryIds(page, client, 'customers', `Code = '${code}'`);
    if (left.length > 0) {
      await deleteIds(page, client, 'customers', left);
    }
  });

  test('a new customer made from the keyboard is deleted through the Actions menu @cross-engine', async ({
    page,
    cast,
    lang,
  }) => {
    const words = DETAILS_TEXT[lang];
    const client = await openTenant(page, cast.admin);
    // A code between C-059 and C-060: after every position a flow reads in ascending order, and
    // never first in descending order, so neither the search page's first rows nor the paging
    // flow's page edge meets it; the hook below removes it however the flow ends.
    const code = `C-0595-${lang}-${Date.now() % 1_000_000}`;
    made = { client, code };
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/1/customers/new');
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await expect(field(page, 'Name').locator('input').first()).toBeVisible();

    // --- The new customer: a name, a code, the first type and a credit limit ---
    await pressUntilFocused(page, 'Tab', '[data-tm-field="Name"] input');
    await page.keyboard.type(`Keyboard ${code}`);
    await pressUntilFocused(page, 'Tab', '[data-tm-field="Code"] input');
    await page.keyboard.type(code);
    await pressUntilFocused(page, 'Tab', '[data-tm-field="CustomerType"] [role="combobox"]');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Enter');
    await pressUntilFocused(page, 'Tab', '[data-tm-field="CreditLimit"] input');
    await page.keyboard.type('1000');
    expect(await saveByKey(page)).toBe(200);
    await expect(page).not.toHaveURL(/\/customers\/new/);
    await landed(page);

    // --- Delete: the Actions menu, its Delete, the confirmation's Delete ---
    await pressUntilFocused(page, 'Tab', '.tm-details__actions');
    await page.keyboard.press('Enter');
    await chooseMenuItem(page, words.delete);
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText(words.deleteTitle);
    while (
      (await page.evaluate(() =>
        document.activeElement?.closest('[role="alertdialog"] button')?.textContent?.trim(),
      )) !== words.delete
    ) {
      await page.keyboard.press('Tab');
    }
    const deleted = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/delete'),
    );
    await page.keyboard.press('Enter');
    expect((await deleted).ok()).toBe(true);
    await expect(page).toHaveURL(/\/1\/customers(?:\?|$)/);
    await expect(firstRow(page, client, 'customers', 'Id', `Code = '${code}'`)).rejects.toThrow();
  });
});
