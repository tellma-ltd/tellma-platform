// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';
import type { Page } from '@playwright/test';

import { expect, holdSelectChunks, test } from '../support/acme';
import { columnKeys } from '../support/entity';
import {
  SEARCH_TEXT,
  codeOf,
  columnHeader,
  gridRows,
  recordReadSignals,
  recordedReads,
  settleRead,
  tiles,
} from '../support/search';

// The search page over the sample customers (spec 0030 §3, §7, §14): it
// lists the real rows the server reads, a header click orders them and a
// second one reverses the order, each in place of the address, and the
// pager reads the next page as a history entry of its own. Then Acme's
// declarations (spec 0030 §2, §19's reference distribution): the
// customers' columns with the credit limit's own cell, their tiles, their
// credit filter and created-by-me switch; and the sales invoices' tabs.

/**
 * The first rendered row's code.
 *
 * @param page - The page.
 * @returns The code.
 */
function firstCode(page: Page): Promise<string> {
  return codeOf(page, gridRows(page).first());
}

test.describe('search page', () => {
  test('lists the customers, orders them by a header and pages through them', async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await settleRead(page, 'customers', () => page.goto('/1/customers'));
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await expect(gridRows(page).first()).toBeVisible();

    // --- A header click orders by the column, then reverses it, replacing the address ---
    const code = columnHeader(page, 'Code');
    await settleRead(page, 'customers', () => code.click());
    await expect(page).toHaveURL('/1/customers?order=Code');
    await expect.poll(() => firstCode(page)).toBe('C-001');
    await settleRead(page, 'customers', () => code.click());
    await expect(page).toHaveURL('/1/customers?order=Code:desc');
    await expect.poll(() => firstCode(page)).toBe('C-060');

    // --- The next page is a history entry of its own, and Back returns to the first ---
    await settleRead(page, 'customers', () => page.locator('tm-pager .tm-pager__next').click());
    await expect(page).toHaveURL('/1/customers?order=Code:desc&page=2');
    await expect.poll(() => gridRows(page).count()).toBeLessThan(50);
    await settleRead(page, 'customers', () => page.goBack());
    await expect(page).toHaveURL('/1/customers?order=Code:desc');
    await expect.poll(() => firstCode(page)).toBe('C-060');
  });

  test.describe('with the worker blocked', () => {
    // The worker claims the page once it activates and answers the lazy files
    // from its own cache, past the page's routes: the hold needs it blocked.
    test.use({ serviceWorkers: 'block' });
    // The hold's route may still be fetching a file when the flow ends; its
    // callback must not outlive the test, or the error it then throws fails
    // the worker and the next test with it.
    test.afterEach(async ({ page }) => {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    });

    // The pager's page-size select loads on demand: a click on its stand-in
    // before it lands opens it when it lands, and the size it picks pages.
    test('a click on the page size before its select loads opens it when it loads', async ({
      page,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      const select = await holdSelectChunks(page);
      await page.goto('/1/customers');
      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
      await expect(gridRows(page).first()).toBeVisible();

      const standIn = page.locator('tm-pager .tm-pager__proxy');
      await standIn.click();
      await expect(standIn).toBeFocused();
      await expect(page.locator('tm-pager tm-select')).toHaveCount(0);

      await select.release();
      await expect(standIn).toHaveCount(0);
      const trigger = page.locator('tm-pager tm-select [role="combobox"]');
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      await page.getByRole('option').first().click();
      await expect(page).toHaveURL('/1/customers?size=20');
      await expect.poll(() => gridRows(page).count()).toBeLessThanOrEqual(20);
    });
  });
});

test.describe("Acme's search declarations", () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch;
    // the first describe keeps the cold load.
    await warmUp(page, '/1');
  });

  // Quarantined: the app sometimes stalls on the offline screen at boot on Linux CI.
  test('the customers show their declared columns in their declared order, the credit limit in its own cell @quarantine', async ({
    page,
  }) => {
    await settleRead(page, 'customers', () => page.goto('/1/customers'));

    // --- The columns and the order the declaration sets, with no order in the address ---
    await expect
      .poll(() => columnKeys(page))
      .toEqual(['Code', 'Name', 'CustomerType', 'Currency', 'CreditLimit', 'IsActive']);
    await expect(page).toHaveURL('/1/customers');
    await expect.poll(() => firstCode(page)).toBe('C-001');

    // --- C-001's limit of 250,000 draws a quarter of the bar beside its text ---
    const cell = gridRows(page).first().locator('acme-credit-cell');
    await expect(cell.locator('.acme-credit-cell__text')).toHaveText(/250[,٬]000|٢٥٠[,٬]٠٠٠/);
    await expect(cell.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '25');

    // --- The number sits physically right of the bar in either direction, where the grid aligns numbers ---
    const text = (await cell.locator('.acme-credit-cell__text').boundingBox())!;
    const bar = (await cell.locator('.acme-credit-cell__bar').boundingBox())!;
    expect(text.x).toBeGreaterThanOrEqual(bar.x + bar.width);
  });

  test("the customers' tiles show the picture, the code under the name and the active badge", async ({
    page,
    lang,
  }) => {
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=tiles'));

    // C-001, the first by the declared order, has a picture (every sixth customer does).
    const first = tiles(page).first();
    await expect(first).toContainText('C-001');
    await expect(first).toContainText(SEARCH_TEXT[lang].active);
    await expect(first.locator('.tm-tiles__image tm-image')).toBeVisible();
  });

  test('the credit filter and the created-by-me switch apply from the Filters popup, each to its own address key', async ({
    page,
    lang,
  }) => {
    const text = SEARCH_TEXT[lang];
    await recordReadSignals(page.context(), 'customers');
    await settleRead(page, 'customers', () => page.goto('/1/customers'));

    // --- The credit filter's High option: C-005, a limit of a million, is the first such customer ---
    await page.locator('tm-search-host [data-tm-filters]').click();
    const credit = page.locator('[data-tm-filters-custom="credit"]');
    await expect(credit).toBeVisible();
    await credit.getByRole('radio', { name: text.creditHigh }).check();
    await settleRead(page, 'customers', () => page.locator('[data-tm-filters-apply]').click());
    await expect(page).toHaveURL('/1/customers?x.credit=high');
    await expect.poll(() => firstCode(page)).toBe('C-005');
    expect(JSON.parse((await recordedReads(page)).at(-1)!.body)).toEqual(
      expect.objectContaining({ filters: ['CreditLimit >= 500000'] }),
    );

    // --- The created-by-me switch, beside it: the sample customers are the seed's, so none is the user's ---
    await page.locator('tm-search-host [data-tm-filters]').click();
    await page.locator('[data-tm-filters-custom="mine"]').getByRole('switch').click();
    await settleRead(page, 'customers', () => page.locator('[data-tm-filters-apply]').click());
    await expect(page).toHaveURL('/1/customers?x.credit=high&x.mine=1');
    expect(JSON.parse((await recordedReads(page)).at(-1)!.body)).toEqual(
      expect.objectContaining({ filters: ['CreditLimit >= 500000', 'CreatedById = me()'] }),
    );
    await expect(page.locator('tm-search-host tm-search-state')).toContainText(text.noMatches);
  });

  test("the sales invoices' tabs show at the title, All first and left out of the address, Open in it", async ({
    page,
    lang,
  }) => {
    const text = SEARCH_TEXT[lang];
    await recordReadSignals(page.context(), 'sales-invoices');
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleRead(page, 'sales-invoices', () => page.goto('/1/sales-invoices'));
    await expect(page.getByRole('heading', { level: 1, name: text.invoices })).toBeVisible();

    // --- From xl the tabs are a segmented control after the title, All chosen ---
    const tabs = page.locator('tm-search-host tm-segmented[data-tm-tabs]');
    await expect(tabs.getByRole('radio', { name: text.tabAll })).toBeChecked();
    expect(JSON.parse((await recordedReads(page)).at(-1)!.body)).not.toHaveProperty('filters');

    // --- Open reads the open invoices under its own address key ---
    await settleRead(page, 'sales-invoices', () =>
      tabs.getByRole('radio', { name: text.tabOpen }).click(),
    );
    await expect(page).toHaveURL('/1/sales-invoices?tab=open');
    await expect(tabs.getByRole('radio', { name: text.tabOpen })).toBeChecked();
    expect(JSON.parse((await recordedReads(page)).at(-1)!.body)).toEqual(
      expect.objectContaining({ filters: ['IsClosed = false'] }),
    );
    await expect(gridRows(page).first()).toBeVisible();
  });
});
