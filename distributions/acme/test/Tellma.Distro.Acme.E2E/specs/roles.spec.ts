// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';

// The roles page against the real server (spec 0032 §5.3): the
// administrator adds a permission to read customers to a new role, types a
// filter in the Filter cell's pane, which the server checks live as a role
// save would, first finding a problem and then none, commits it to the
// cell, then saves. A role's save is a sensitive securable's (spec 0014
// §4.3), held to the step-up bar, which this suite's email-code sign-in does
// not reach: so the save is refused with step-up-required and the page asks
// the user to confirm it's them, and nothing is stored. Each run fills a
// role of its own, named by the clock. Both projects run it, each with an
// administrator whose account reads its language.

/** The role page's words the flow matches, in a project's language. */
interface RolesText {
  /** The customers' resource label. */
  readonly customers: string;
  /** The Read action's label. */
  readonly read: string;
  /** The expression editor's status when the check finds nothing wrong. */
  readonly noProblems: string;
  /** The title of the dialog that asks for a stronger sign-in before a save. */
  readonly confirmItsYou: string | RegExp;
}

/** The words in each language, as the server's labels and the platform's strings word them. */
const ROLES_TEXT: Readonly<Record<AcmeLanguage, RolesText>> = {
  en: {
    customers: 'Customers',
    read: 'Read',
    noProblems: 'No problems',
    confirmItsYou: "Confirm it's you",
  },
  ar: {
    customers: 'العملاء',
    read: 'قراءة',
    noProblems: 'لا توجد مشكلات',
    confirmItsYou: /^(?:أكّد|أكّدي) هويتك$/u,
  },
};

/** A filter that names no field of a customer. */
const BAD_FILTER = 'Nmae = 1';

/** A filter the server accepts on customers. */
const GOOD_FILTER = 'CreditLimit > 0';

test.describe('roles', () => {
  test('fills a role with a filtered permission checked live, whose save asks for a step-up', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    const words = ROLES_TEXT[lang];
    await signInAs(page, cast.admin);
    await page.goto('/1/roles/new');
    await page.locator('[data-tm-field="Name"] input').first().fill(`E2E role ${Date.now()}`);

    // --- The pair: customers, on the placeholder row's Resource cell, then Read ---
    const permissions = page.locator('tm-role-permissions');
    const placeholder = permissions.locator('.tm-grid__row--placeholder');
    // Enter opens the cell's picker: the status column comes first.
    await placeholder.locator('[role="gridcell"]').nth(1).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${words.customers}`, 'u') })
      .first()
      .click();
    const row = permissions.locator('[role="row"]').filter({ hasText: words.customers }).first();
    await expect(row).toBeVisible();
    await row.locator('[role="gridcell"]').nth(2).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${words.read}`, 'u') })
      .first()
      .click();
    await expect(row.locator('[role="gridcell"]').nth(2)).toContainText(words.read);

    // --- The completed pair's row-end link fits its column: the row's cells keep the grid's row height ---
    const endCell = row.locator('[data-tm-endcell]');
    await expect(endCell.locator('a[href]')).toBeVisible();
    const rowHeight = (await placeholder.locator('[role="gridcell"]').nth(3).boundingBox())?.height;
    expect(rowHeight).toBeGreaterThan(0);
    expect((await endCell.boundingBox())?.height).toBe(rowHeight);
    expect((await row.locator('[role="gridcell"]').nth(3).boundingBox())?.height).toBe(rowHeight);

    // --- The filter: typed in the pane, checked live, then committed ---
    await row.locator('[role="gridcell"]').nth(3).click();
    await page.keyboard.press('Enter');
    const pane = page.locator('[data-tm-popup]');
    const editor = pane.locator('textarea.tm-expression-editor__input');
    await expect(editor).toBeVisible();
    await editor.fill(BAD_FILTER);
    await expect(editor).toHaveAttribute('aria-invalid', 'true');
    await editor.fill(GOOD_FILTER);
    await expect(pane.locator('.tm-expression-editor__status-text')).toHaveText(words.noProblems);
    await expect(editor).not.toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Control+Enter');
    await expect(pane).toBeHidden();
    await expect(row.locator('[role="gridcell"]').nth(3)).toContainText(GOOD_FILTER);

    // --- Save: refused until the session steps up, and the page asks for it ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/roles/save'),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    const refusal = await saved;
    expect(refusal.status()).toBe(401);
    expect(((await refusal.json()) as { readonly code?: unknown }).code).toBe('step-up-required');
    await expect(page.getByRole('alertdialog', { name: words.confirmItsYou })).toBeVisible();
  });
});
