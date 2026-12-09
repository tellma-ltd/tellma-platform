// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { ADMIN_TEXT, saveSteppingUp, withPasskey } from '../support/admin';
import { type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';

// The users page against the real server (spec 0032 §4, §14). The steward,
// which steps up with a passkey of its own when its first Save asks, creates a person with a one-hour
// membership of the sample Auditors role and saves it, and a service account
// whose credentials it issues and copies: a user's save and its credentials
// are a sensitive securable's (spec 0014 §4.3). The administrator reads the
// sample data's New user, with a scheduled and an ended membership, and
// checks the delivery of the sample's Invited user's invitation, neither of
// which needs a step-up. The auditor, who may only read users, meets a user
// with no Access tab, and Edit disabled. Each run's own users are named by the
// clock. Both projects run every flow, each with principals whose accounts
// read its language, so the grid, its window editor and the dialogs run
// right to left too.

/** The sample data's New user, never invited. */
const NEW_USER = 'new-user@example.com';

/** The sample data's Invited user. */
const INVITED_USER = 'invited-user@example.com';

/** The user page's words the flows match beyond the admin strings, in a project's language. */
interface UsersText {
  /** The Individual option of the Kind field. */
  readonly individual: string;
  /** The Service account option of the Kind field. */
  readonly service: string;
  /** The Issue credentials action. */
  readonly issueCredentials: string;
  /** The start of a scheduled window's Period words. */
  readonly scheduledFrom: string;
}

/** The words in each language, as the server's labels and the admin strings word them. */
const USERS_TEXT: Readonly<Record<AcmeLanguage, UsersText>> = {
  en: {
    individual: 'Individual',
    service: 'Service account',
    issueCredentials: 'Issue credentials',
    scheduledFrom: 'Scheduled from',
  },
  ar: {
    individual: 'فرد',
    service: 'حساب خدمة',
    issueCredentials: 'إصدار بيانات الاعتماد',
    scheduledFrom: 'مجدولة من',
  },
};

/**
 * Opens a user's page by its email, read through the tenant's API.
 *
 * @param page - The page, signed in.
 * @param user - The principal.
 * @param email - The user's email.
 */
async function openUser(page: Page, user: string, email: string): Promise<void> {
  const client = await openTenant(page, user);
  const [id] = await firstRow(page, client, 'users', 'Id', `Email = '${email}'`);
  await page.goto(`/1/users/${String(id)}`);
  await landed(page);
}

/**
 * Chooses a Kind on a new user's page.
 *
 * @param page - The page, creating a user.
 * @param kind - The option's label.
 */
async function chooseKind(page: Page, kind: string): Promise<void> {
  await page.locator('[data-tm-field="Kind"]').getByRole('combobox').click();
  await page.getByRole('option', { name: kind, exact: true }).click();
}

test.describe('users', () => {
  test('the sample New user shows its badge and its scheduled and ended memberships', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.admin, NEW_USER);
    await expect(page.getByText(words.notInvited, { exact: true })).toBeVisible();

    // --- The memberships: Sales from a month on, and Customer editors, which ended seconds after the seed ---
    const rows = page.locator('tm-user-memberships [role="row"]');
    await expect(rows.filter({ hasText: USERS_TEXT[lang].scheduledFrom })).toHaveCount(1);
    await expect(rows.filter({ hasText: words.expired })).toHaveCount(1);
  });

  test('the sample Invited user’s Sign-in tab checks its invitation’s delivery', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.admin, INVITED_USER);
    await expect(page.getByText(words.invited, { exact: true }).first()).toBeVisible();

    // --- Check delivery: the answer replaces the button, whatever the provider tracks ---
    await page.getByRole('tab', { name: words.signInTab, exact: true }).click();
    const line = page.locator('.tm-user-sign-in__line');
    await line.getByRole('button', { name: words.checkDelivery, exact: true }).click();
    await expect(line.getByRole('button')).toHaveCount(0);
    await expect(line).not.toHaveText('');
    await expect(page.locator('.tm-user-sign-in__error')).toHaveCount(0);
  });

  test('a reader of users meets a user with no Access tab and Edit disabled', async ({
    page,
    cast,
    lang,
  }) => {
    const words = ADMIN_TEXT[lang];
    await openUser(page, cast.auditor, NEW_USER);
    await expect(page.getByRole('tab', { name: words.signInTab, exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: words.accessTab, exact: true })).toHaveCount(0);
    await expect(page.locator(DETAILS.edit)).toBeDisabled();
  });

  test.describe('the steward', () => {
    // One steward per project, stepping up once per flow.
    test.describe.configure({ mode: 'serial' });

    test('creates a person with a one-hour Auditors membership, and saves it after stepping up', async ({
      page,
      cast,
      lang,
    }) => {
      const words = ADMIN_TEXT[lang];
      const stamp = Date.now();
      // The warm-up, the passkey and the second sign-in come before the flow itself.
      test.slow();
      await withPasskey(page, cast.steward, '/1/users/new');

      // --- The person: a name, the kind and the sign-in email ---
      await page.locator('[data-tm-field="Name"] input').first().fill(`E2E user ${stamp}`);
      await chooseKind(page, USERS_TEXT[lang].individual);
      await page.locator('[data-tm-field="Email"] input').fill(`e2e-${stamp}@example.com`);

      // --- The membership: the Auditors role on the placeholder row ---
      const memberships = page.locator('tm-user-memberships');
      const placeholder = memberships.locator('.tm-grid__row--placeholder');
      // Enter opens the cell's picker first: a letter off the US keyboard, such
      // as Arabic's, is typed as text with no key event, so it cannot open it.
      await placeholder.locator('[role="gridcell"]').first().click();
      await page.keyboard.press('Enter');
      await page.keyboard.type(words.auditors);
      await page
        .getByRole('option', { name: new RegExp(`^${words.auditors}`, 'u') })
        .first()
        .click();
      const row = memberships.locator('[role="row"]').filter({ hasText: words.auditors }).first();
      await expect(row).toBeVisible();

      // --- Its window: Time-limited, from now for an hour, committed from the Period pane ---
      await row.locator('[role="gridcell"]').nth(1).click();
      await page.keyboard.press('Enter');
      const pane = page.locator('[data-tm-popup]');
      await expect(pane).toBeVisible();
      // A segmented control's native radio lies over its label, so each choice is checked through the radio itself.
      await pane.getByRole('radio', { name: words.timeLimited, exact: true }).check();
      await pane.getByRole('radio', { name: words.hour, exact: true }).check();
      await page.keyboard.press('Control+Enter');
      await expect(pane).toBeHidden();

      // --- Save: refused until the session steps up, then saved, and the page lands in view mode ---
      expect(await saveSteppingUp(page, 'users', lang)).toBe(200);
      await expect(page.locator(DETAILS.edit)).toBeFocused();
      await expect(page).not.toHaveURL(/\/users\/new/);
      await expect(page.getByText(words.notInvited, { exact: true })).toBeVisible();
      await expect(
        memberships.locator('[role="row"]').filter({ hasText: words.auditors }),
      ).toHaveCount(1);
    });

    test('creates a service account, issues its credentials and copies both', async ({
      page,
      cast,
      lang,
    }) => {
      const words = ADMIN_TEXT[lang];
      const name = `E2E service ${Date.now()}`;
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      // The warm-up, the passkey and the second sign-in come before the flow itself.
      test.slow();
      await withPasskey(page, cast.steward, '/1/users/new');
      await page.locator('[data-tm-field="Name"] input').first().fill(name);
      await chooseKind(page, USERS_TEXT[lang].service);
      expect(await saveSteppingUp(page, 'users', lang)).toBe(200);
      await expect(page.locator(DETAILS.edit)).toBeFocused();

      // --- Issue credentials: confirmed, then shown once ---
      await page
        .getByRole('button', { name: USERS_TEXT[lang].issueCredentials, exact: true })
        .click();
      const confirm = page.getByRole('dialog');
      await confirm
        .getByRole('button', { name: USERS_TEXT[lang].issueCredentials, exact: true })
        .click();
      const shown = page
        .getByRole('dialog')
        .filter({ has: page.getByRole('button', { name: words.copyBoth }) });
      await expect(shown).toBeVisible();
      await shown.getByRole('button', { name: words.copyBoth }).click();

      // --- Copy both: the clipboard holds the client id and the secret, and Done closes without asking ---
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied.split('\n')).toHaveLength(2);
      await shown.getByRole('button', { name: words.done, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      // --- The Sign-in tab shows the client id, never the secret ---
      await page.getByRole('tab', { name: words.signInTab, exact: true }).click();
      const clientId = copied.split('\n')[0]!.split(/:\s*/u).pop()!;
      await expect(page.locator('.tm-user-sign-in__client')).toHaveText(clientId);
      const secret = copied.split('\n')[1]!.split(/:\s*/u).pop()!;
      await expect(page.locator('body')).not.toContainText(secret);
    });
  });
});
