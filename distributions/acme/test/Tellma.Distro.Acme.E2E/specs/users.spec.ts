// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';

// The users page against the real server (spec 0032 §4.1): the
// administrator creates a person with a time-limited membership of the
// sample Sales role, chosen in the role's picker and bounded in the Period
// column's window editor, then saves. A user's save is a sensitive
// securable's (spec 0014 §4.3), held to the step-up bar, which this suite's
// email-code sign-in does not reach and cannot yet step up to (session.spec's
// pending step-up save): so the save is refused with step-up-required and
// the page asks the user to confirm it's them. Each run fills a user of its
// own, named and addressed by the clock. Both projects run it, each with an
// administrator whose account reads its language, so the grid's pane and its
// window editor run right to left too (spec 0032 §14).

/** The user page's words the flow matches, in a project's language. */
interface UsersText {
  /** The Individual option of the Kind field. */
  readonly individual: string;
  /** The sample Sales role's name. */
  readonly sales: string;
  /** The window editor's Time-limited choice. */
  readonly timeLimited: string;
  /** The window editor's one-day duration. */
  readonly day: string;
  /** The start of an active window's Period words. */
  readonly activeUntil: string;
  /** The title of the dialog that asks for a stronger sign-in before a save. */
  readonly confirmItsYou: string | RegExp;
}

/** The words in each language, as the server's labels and the admin strings word them. */
const USERS_TEXT: Readonly<Record<AcmeLanguage, UsersText>> = {
  en: {
    individual: 'Individual',
    sales: 'Sales',
    timeLimited: 'Time-limited',
    day: '1 day',
    activeUntil: 'Active until',
    confirmItsYou: "Confirm it's you",
  },
  ar: {
    individual: 'فرد',
    sales: 'المبيعات',
    timeLimited: 'محددة المدة',
    day: 'يوم',
    activeUntil: 'سارية حتى',
    confirmItsYou: /^(?:أكّد|أكّدي) هويتك$/u,
  },
};

test.describe('users', () => {
  // Quarantined: a commit just before a minute rolls over sometimes shows the membership as Scheduled.
  test('fills a user with a time-limited membership, whose save asks for a step-up @quarantine', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    const words = USERS_TEXT[lang];
    const stamp = Date.now();
    await signInAs(page, cast.admin);
    await page.goto('/1/users/new');

    // --- The person: a name, the kind and the sign-in email ---
    await page.locator('[data-tm-field="Name"] input').first().fill(`E2E user ${stamp}`);
    await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
    await page.getByRole('option', { name: words.individual, exact: true }).click();
    await page.locator('[data-tm-field="Email"] input').fill(`e2e-${stamp}@example.com`);

    // --- The membership: the Sales role on the placeholder row ---
    const memberships = page.locator('tm-user-memberships');
    const placeholder = memberships.locator('.tm-grid__row--placeholder');
    // Enter opens the cell's picker first: a letter off the US keyboard, such
    // as Arabic's, is typed as text with no key event, so it cannot open it.
    await placeholder.locator('[role="gridcell"]').first().click();
    await page.keyboard.press('Enter');
    await page.keyboard.type(words.sales);
    await page
      .getByRole('option', { name: new RegExp(`^${words.sales}`, 'u') })
      .first()
      .click();
    const row = memberships.locator('[role="row"]').filter({ hasText: words.sales }).first();
    await expect(row).toBeVisible();

    // --- Its window: Time-limited, from now for a day, committed from the Period pane ---
    await row.locator('[role="gridcell"]').nth(1).click();
    await page.keyboard.press('Enter');
    const pane = page.locator('[data-tm-popup]');
    await expect(pane).toBeVisible();
    // A segmented control's native radio lies over its label, so each choice is checked through the radio itself.
    await pane.getByRole('radio', { name: words.timeLimited, exact: true }).check();
    await pane.getByRole('radio', { name: words.day, exact: true }).check();
    await page.keyboard.press('Control+Enter');
    await expect(row.locator('[role="gridcell"]').nth(1)).toContainText(words.activeUntil);

    // --- Save: refused until the session steps up, and the page asks for it ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/users/save'),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    const refusal = await saved;
    expect(refusal.status()).toBe(401);
    expect(((await refusal.json()) as { readonly code?: unknown }).code).toBe('step-up-required');
    await expect(page.getByRole('alertdialog', { name: words.confirmItsYou })).toBeVisible();
  });
});
