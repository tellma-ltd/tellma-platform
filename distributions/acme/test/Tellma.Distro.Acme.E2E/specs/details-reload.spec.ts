// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page, type Route } from '@playwright/test';
import { tmFetchRoute } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_TEXT,
  drafted,
  enterEdit,
  field,
  firstRow,
  freshAmount,
  landed,
  openTenant,
} from '../support/details';
import { gridRows, settleRead } from '../support/search';

// An edit that meets a reload or a Back on a customer's details page, against
// the real server (spec 0031 §8.1, §8.7, §11): a reload while the save is in
// flight restores the edit with the notice that the save may have finished,
// and the next Save meets the user's own saved version; a reload into a
// build whose save contract changed reconciles the draft and says so; and
// Back while the save is in flight is refused, the history kept, so Back
// leaves once the save lands. Each flow edits a customer of its own in each
// language, so the flows and the projects run in parallel and again on a
// database a previous run kept.

/** The customers' save route, as the app calls it. */
const SAVE_ROUTE = '**/1/api/web/customers/save';

/**
 * Opens a customer's page, enters edit mode, types a credit limit and waits
 * for its draft in the tab's session storage.
 *
 * @param page - The page, signed in.
 * @param id - The customer's id.
 * @param limit - The credit limit typed.
 * @returns The field's text once it lost focus, as the page formats it.
 */
async function editLimit(page: Page, id: number, limit: number): Promise<string> {
  await page.goto(`/1/customers/${id}`);
  await landed(page);
  await enterEdit(page);
  const input = field(page, 'CreditLimit').locator('input');
  await input.fill(String(limit));
  await input.blur();
  await expect.poll(() => drafted(page, String(limit))).toBe(true);
  return input.inputValue();
}

/**
 * The customer's credit limit, through the tenant's API.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param code - The customer's code.
 * @returns The credit limit, as a number.
 */
async function creditLimit(page: Page, client: string, code: string): Promise<number> {
  return Number(
    (await firstRow(page, client, 'customers', 'CreditLimit', `Code = '${code}'`))[0] ?? 0,
  );
}

test.describe('details reload', () => {
  test('a reload during a save restores the edit with its notice, then the next Save meets the saved version', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const code = DETAILS_CUSTOMERS[lang].reloadSave;
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, code);
    const limit = freshAmount();
    const shown = await editLimit(page, id, limit);

    // --- The save reaches the server, which commits it; its answer never reaches the page ---
    let committed!: (route: Route) => void;
    const reached = new Promise<Route>((resolve) => (committed = resolve));
    await page.context().route(SAVE_ROUTE, async (route) => {
      // Sent twice, the save would still count once: the second meets the version the first saved, and is refused.
      await tmFetchRoute(route);
      committed(route);
    });
    await page.locator(DETAILS.save).click();
    const held = await reached;
    expect(await creditLimit(page, client, code)).toBe(limit);

    // --- The reload restores the edit, and the strip says the save may have finished ---
    // The route stays until the reload has left the page: one dropped earlier passes the held save's answer on.
    await page.reload();
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await expect(field(page, 'CreditLimit').locator('input')).toHaveValue(shown);
    await expect(page.locator(DETAILS.notice)).toContainText(DETAILS_TEXT[lang].savingNotice);
    await held.abort().catch(() => undefined);
    await page.context().unroute(SAVE_ROUTE);

    // --- Save meets the user's own saved version, and Reload saved version shows it ---
    await page.locator(DETAILS.save).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(text.conflictTitle);
    await expect(dialog).toContainText(text.conflictSelf);
    await dialog.getByRole('button', { name: text.reloadSaved }).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    expect(await drafted(page, String(limit))).toBe(false);
  });

  test('a reload into a build with a changed save contract reconciles the draft and says so', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const code = DETAILS_CUSTOMERS[lang].contract;
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, code);
    const limit = freshAmount();
    const shown = await editLimit(page, id, limit);

    // --- The next document finds its draft stored under another contract, as after a deploy that changed it ---
    await page.addInitScript(() => {
      if (sessionStorage.getItem('acme.e2e.contract-changed') !== null) {
        return;
      }
      sessionStorage.setItem('acme.e2e.contract-changed', '1');
      // Every object holding the draft's fingerprint gets another, wherever the drafts service nests it.
      const doctor = (value: unknown): unknown => {
        if (Array.isArray(value)) {
          return value.map(doctor);
        }
        if (value !== null && typeof value === 'object') {
          const entries = Object.entries(value).map(([key, member]) => [
            key,
            key === 'contract' ? 'acme-e2e-previous-contract' : doctor(member),
          ]);
          return Object.fromEntries(entries);
        }
        return value;
      };
      for (const key of Object.keys(sessionStorage).filter((key) => key.startsWith('tm.draft:'))) {
        sessionStorage.setItem(
          key,
          JSON.stringify(doctor(JSON.parse(sessionStorage.getItem(key) ?? 'null'))),
        );
      }
    });
    await page.reload();

    // --- The edit returns, its value carried over by the reconcile, and the strip says the record was updated ---
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await expect(field(page, 'CreditLimit').locator('input')).toHaveValue(shown);
    await expect(page.locator(DETAILS.notice)).toContainText(DETAILS_TEXT[lang].updatedNotice);

    // --- Cancel discards it, so the run leaves no draft and nothing saved ---
    await page.locator(DETAILS.cancel).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    expect(await drafted(page, String(limit))).toBe(false);
  });

  test('Back during a save is refused with the history kept, then leaves once the save lands', async ({
    page,
    cast,
    lang,
  }) => {
    const code = DETAILS_CUSTOMERS[lang].backSave;
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, code);
    const limit = freshAmount();

    // --- The record opened from its list, so Back is an in-app navigation the router guards ---
    await settleRead(page, 'customers', () => page.goto('/1/customers?view=grid'));
    const list = page.url();
    await gridRows(page).filter({ hasText: code }).locator('a').first().click();
    await expect(page).toHaveURL(new RegExp(`/1/customers/${id}(?:\\?|$)`));
    await landed(page);
    const record = page.url();
    await enterEdit(page);
    const input = field(page, 'CreditLimit').locator('input');
    await input.fill(String(limit));
    await input.blur();

    // --- The save waits at the network while Back is pressed ---
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.context().route(SAVE_ROUTE, async (route) => {
      await released;
      await route.continue();
    });
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/save'),
    );
    await page.locator(DETAILS.save).click();
    await expect(page.locator('tm-busy-overlay')).toBeVisible();
    await page.evaluate(() => history.back());

    // --- Refused: the page stays on the record, the save still running ---
    await expect(page).toHaveURL(record);
    await expect(page.locator(DETAILS.save)).toBeVisible();

    // --- The save lands; Back then leaves to the entry before the record ---
    release();
    expect((await saved).status()).toBe(200);
    await page.context().unroute(SAVE_ROUTE);
    await expect(page.locator(DETAILS.edit)).toBeFocused();
    expect(await creditLimit(page, client, code)).toBe(limit);
    await page.goBack();
    await expect(page).toHaveURL(list);
  });
});
