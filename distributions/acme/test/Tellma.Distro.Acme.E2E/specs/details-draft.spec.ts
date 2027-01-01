// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';

// An edit on a customer's details page survives a reload (spec 0031 §11)
// against the real server: the draft goes to the tab's session storage as
// the user types, the reload's new app finds it, reads the record for its
// stamp and resumes the edit with the typed value and the strip's notice.
// Cancel then discards the edit, so the run leaves no draft. Each project
// edits a customer of its own, so the projects run in parallel and again on
// a database a previous run kept; nothing is saved.

/** The customer each project's flow edits, by the project's language, so no two parallel runs edit one customer. */
const CUSTOMERS: Readonly<Record<AcmeLanguage, string>> = {
  en: 'C-015',
  ar: 'C-016',
};

/**
 * Signs in and opens tenant 1, capturing the `Tellma-Client` header the app
 * sends, which a direct call to the API needs.
 *
 * @param page - A fresh page.
 * @param user - The principal.
 * @returns The header's value.
 */
async function openTenant(page: Page, user: string): Promise<string> {
  await signInAs(page, user);
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  return (await call).headers()['tellma-client']!;
}

/**
 * Reads a customer's id by its code through the tenant's API, as the app calls it.
 *
 * @param page - A page of the app, signed in.
 * @param client - The `Tellma-Client` header the app sends.
 * @param code - The customer's code.
 * @returns The id.
 */
async function customerId(page: Page, client: string, code: string): Promise<number> {
  return page.evaluate(
    async ({ client, code }) => {
      const response = await fetch('/1/api/web/customers/query', {
        method: 'POST',
        headers: { 'Tellma-Client': client, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          select: 'Id',
          filters: [`Code = '${code}'`],
          take: 1,
          includeInactive: true,
        }),
      });
      const text = await response.text();
      const page = JSON.parse(text) as { rows?: { rows: [number][] } };
      const row = page.rows?.rows[0];
      if (row === undefined) {
        throw new Error(`The customers query answered ${response.status}: ${text.slice(0, 600)}`);
      }
      return row[0];
    },
    { client, code },
  );
}

/**
 * Whether the tab's session storage holds a draft with a value.
 *
 * @param page - The page.
 * @param value - The value the draft holds.
 * @returns Whether it does.
 */
function drafted(page: Page, value: string): Promise<boolean> {
  return page.evaluate(
    (value) =>
      Object.keys(sessionStorage).some(
        (key) => key.startsWith('tm.draft:') && (sessionStorage.getItem(key) ?? '').includes(value),
      ),
    value,
  );
}

test.describe('details draft', () => {
  // The edit side's chunks load here, which the worker's install would hold.
  blockServiceWorker();

  test('reload during edit restores the draft', async ({ page, text, cast, lang }) => {
    const code = CUSTOMERS[lang];
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, code);
    // A value no earlier run left: the record is never saved, so the code only marks this run's draft.
    const typed = `${code}-${Date.now() % 100_000}`;

    // --- Edit, type, and wait for the draft past its debounce ---
    await page.goto(`/1/customers/${id}`);
    await page.getByRole('button', { name: text.edit, exact: true }).click();
    const save = page.getByRole('button', { name: text.save, exact: true });
    await expect(save).toBeVisible();
    const input = page.locator('[data-tm-field="Code"] input');
    await input.fill(typed);
    await expect.poll(() => drafted(page, typed)).toBe(true);

    // --- The reload resumes the edit with the typed value, and the strip says so ---
    await page.reload();
    await expect(save).toBeVisible();
    await expect(input).toHaveValue(typed);
    await expect(page.locator('tm-details-notice')).toContainText(text.draftRestored);

    // --- Cancel discards the edit and its draft ---
    await page.getByRole('button', { name: text.cancel, exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
    await expect(input).toHaveCount(0);
    expect(await drafted(page, typed)).toBe(false);
  });
});
