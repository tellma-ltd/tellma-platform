// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  FIRST_CUSTOMER,
  columnHeaders,
  gridRows,
  holdUserWrites,
  readsBeforeBarrier,
  recordEntityReads,
  releaseUserWrites,
  settleSearch,
} from '../support/entity';
import { SHELL_TEXT, openSessionMenu, sessionButton } from '../support/shell';

// A language switch needs no request (spec 0029 §6.2, §18; spec 0030 §5.4):
// the entity model and its labels are on the device, and the grid's plan
// reads every admitted slot of the multilingual names, so the switch
// re-renders the column labels, the names and the details title from the
// held rows, with no read of entity data or metadata. The switch's own
// locale write is held unanswered and aborted at the flow's end, so the
// shared principal's stored language never changes; the shell's own
// traffic around a switch is the shell's specs' to pin.

/** Each language's name as the language submenu lists it. */
const NATIVE_NAMES: Readonly<Record<AcmeLanguage, string>> = { en: 'English', ar: 'العربية' };

/** The Name column's label in each language. */
const NAME_COLUMN: Readonly<Record<AcmeLanguage, string>> = { en: 'Name', ar: 'الاسم' };

/**
 * Switches the app's language through the session menu, and waits until
 * the page reads it.
 *
 * @param page - The page.
 * @param from - The language the page reads now.
 * @param to - The other language.
 */
async function switchLanguage(page: Page, from: AcmeLanguage, to: AcmeLanguage): Promise<void> {
  const menu = await openSessionMenu(page, from);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[from].language}`) }).click();
  await page.getByRole('menuitemradio', { name: NATIVE_NAMES[to] }).click();
  // The switch re-renders the whole app in the other language: on a busy machine, a while.
  await expect(page.locator('html')).toHaveAttribute('lang', to, { timeout: 15_000 });
  await expect(sessionButton(page, to)).toBeVisible({ timeout: 15_000 });
}

test.describe('entity language switch', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await holdUserWrites(page.context());
  });

  // The page closes while the locale write is held, so the write it would
  // flush as it goes never reaches the user's stored language.
  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('the customers grid re-renders its labels and names in the other language with no request', async ({
    page,
    lang,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    // Ordered by code, so the order term does not depend on the language.
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Code'));
    const name = columnHeaders(page).and(page.locator('[data-key="Name"]'));
    await expect(name).toContainText(NAME_COLUMN[lang]);
    await expect(gridRows(page).first()).toContainText(FIRST_CUSTOMER[lang].name);

    const reads = recordEntityReads(page);
    await switchLanguage(page, lang, other);
    await expect(name).toContainText(NAME_COLUMN[other]);
    await expect(gridRows(page).first()).toContainText(FIRST_CUSTOMER[other].name);
    expect(await readsBeforeBarrier(page, reads), 'the switch read nothing').toEqual([]);
  });

  test("a customer's details title re-renders its display name in the other language with no request", async ({
    page,
    lang,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Code'));
    // The details page shows the row the grid held at once, then reads the record: the switch
    // waits for that read, so it is not taken for one the switch set off.
    const record = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/get'),
    );
    await gridRows(page).first().locator('a').first().click();
    expect((await record).status()).toBe(200);
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`C-001 - ${FIRST_CUSTOMER[lang].name}`, { timeout: 15_000 });
    // The page's sales card runs its report once the layout shows, after the record's read: the
    // switch waits for that run to land too, so it is not taken for one the switch set off. The
    // switch itself re-labels the card with no run (spec 0034 §3.5).
    await expect(page.locator('main tm-report-host')).toHaveAttribute(
      'data-status',
      /^(?:ready|waiting|error)$/,
      { timeout: 15_000 },
    );

    const reads = recordEntityReads(page);
    await switchLanguage(page, lang, other);
    await expect(title).toHaveText(`C-001 - ${FIRST_CUSTOMER[other].name}`);
    expect(await readsBeforeBarrier(page, reads), 'the switch read nothing').toEqual([]);
  });
});
