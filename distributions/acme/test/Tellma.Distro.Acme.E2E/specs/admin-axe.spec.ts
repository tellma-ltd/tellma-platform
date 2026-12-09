// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { expectNoAxeViolations } from '@tellma/core-testing/e2e';

import { ADMIN_TEXT } from '../support/admin';
import { ACME_TENANTS, type AcmeLanguage, type AcmeText, expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';
import { animationsFinished } from '../support/entity';

// The stock admin pages under axe (spec 0032 §13, §14, WCAG AA), in each
// project's direction. The pull-request tier scans a subset in the light
// theme: the sample New user's page with its memberships, the Invoicing
// settings tab with Acme's own body, in view and edit mode, the access
// page's holders of a permission, My settings' profile, and a center in
// Acme's own layout. The nightly tier scans the whole battery in the light
// and the dark theme: that subset, then the users' search page, a role's
// permissions with a Filter cell's popup open and its members, the General
// tab with its language confirmation and its step-up notice, a generic
// category tab, the Invite and Preferences dialogs, the access page's By
// user tab and its empty state, and My settings' Language & region, Display
// and Notifications sections. The credentials dialogs are scanned where a
// service account is made, by the users flow. No flow saves: every edit is
// cancelled.

/**
 * Scans the page once its finite animations have run.
 *
 * @param page - The page.
 */
async function scan(page: Page): Promise<void> {
  // The pointer rests where no control is, so the scan reads each control at rest,
  // not hovered where an earlier click left the pointer over a page drawn since.
  await page.mouse.move(0, 0);
  // Mid-fade, a text reads as faded as it is drawn.
  await animationsFinished(page);
  await expectNoAxeViolations(page);
}

/**
 * Scans the pull-request tier's subset: a user, the Invoicing tab in view and
 * edit mode, the access page, My profile and a center.
 *
 * @param page - The page, signed in as an administrator.
 * @param client - The `Tellma-Client` header the app sends.
 * @param text - The project's texts.
 */
async function scanSubset(page: Page, client: string, text: AcmeText): Promise<void> {
  // --- A user with a scheduled and an ended membership ---
  const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
  await page.goto(`/1/users/${String(user)}`);
  await landed(page);
  await expect(page.locator('tm-user-memberships [role="row"]').nth(1)).toBeVisible();
  await scan(page);

  // --- The Invoicing tab, in view mode and then in edit mode, left unsaved ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
  await expect(page.locator('.acme-invoicing-tab__preview')).toBeVisible();
  await scan(page);
  await page.getByRole('button', { name: text.edit, exact: true }).click();
  await expect(page.getByRole('button', { name: text.save, exact: true })).toBeVisible();
  await scan(page);
  await page.getByRole('button', { name: text.cancel, exact: true }).click();
  await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();

  // --- The access page: who may save sales invoices ---
  await page.goto('/1/access?resource=acme.SalesInvoice&action=Save');
  await expect(page.locator('a.tm-access-page-body__name').first()).toBeVisible();
  await scan(page);

  // --- My settings: the profile ---
  await page.goto('/1/me/profile');
  await expect(page.locator(DETAILS.edit)).toBeVisible();
  await scan(page);

  // --- A center, in Acme's own layout ---
  const [center] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
  await page.goto(`/1/centers/${String(center)}`);
  await landed(page);
  await scan(page);
}

/**
 * Scans the rest of the battery: the pages, tabs, dialogs, popups, notices
 * and empty states beyond the subset.
 *
 * @param page - The page, signed in as an administrator.
 * @param client - The `Tellma-Client` header the app sends.
 * @param text - The project's texts.
 * @param lang - The project's language.
 */
async function scanRest(
  page: Page,
  client: string,
  text: AcmeText,
  lang: AcmeLanguage,
): Promise<void> {
  const words = ADMIN_TEXT[lang];

  // --- The users' search page ---
  await page.goto('/1/users');
  await expect(page.locator('[role="row"]').nth(1)).toBeVisible();
  await scan(page);

  // --- A role: its permissions with a Filter cell's popup open, read-only in view mode, then its members ---
  const [role] = await firstRow(page, client, 'roles', 'Id', "Code = 'Sales'");
  await page.goto(`/1/roles/${String(role)}`);
  await landed(page);
  const permissions = page.locator('tm-role-permissions');
  await scan(page);
  await permissions.locator('[role="row"]').nth(1).locator('[role="gridcell"]').nth(3).click();
  await page.keyboard.press('F2');
  await expect(page.locator('[data-tm-popup]')).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tm-popup]')).toBeHidden();
  await page.getByRole('tab').nth(1).click();
  await expect(page.locator('tm-role-members')).toBeVisible();
  await scan(page);

  // --- The General tab: view mode, then a content language's confirmation and the step-up notice ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/general`);
  await expect(page.locator(DETAILS.edit)).toBeVisible();
  await scan(page);
  await page.locator(DETAILS.edit).click();
  const panel = page.getByRole('tabpanel');
  // The second group is the secondary language, which holds a value: changing it to another asks first.
  await panel.getByRole('group').nth(1).getByRole('combobox').click();
  await page.getByRole('option', { selected: false }).last().click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await panel.getByRole('textbox').first().fill(`Acme Sandbox ${Date.now()}`);
  await expect(page.locator('tm-details-notice')).toBeVisible();
  await scan(page);
  await page.locator(DETAILS.cancel).click();
  await page.getByRole('alertdialog').getByRole('button', { name: text.discard }).click();
  await expect(page.locator(DETAILS.edit)).toBeVisible();

  // --- A category tab with no body of the distribution's own ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/sales`);
  await expect(page.locator('[data-tm-setting]').first()).toBeVisible();
  await scan(page);

  // --- The Invite dialog on the New user, cancelled ---
  const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
  await page.goto(`/1/users/${String(user)}`);
  await landed(page);
  await page.getByRole('button', { name: words.invite, exact: true }).click();
  const invite = page.getByRole('dialog');
  await expect(invite).toBeVisible();
  await scan(page);
  await invite.getByRole('button', { name: text.cancel, exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // --- The Preferences dialog on the Invited user, once its notifications load ---
  const [invited] = await firstRow(
    page,
    client,
    'users',
    'Id',
    "Email = 'invited-user@example.com'",
  );
  await page.goto(`/1/users/${String(invited)}`);
  await landed(page);
  await page.getByRole('button', { name: words.preferences, exact: true }).click();
  const preferences = page.getByRole('dialog');
  await expect(preferences.locator('td.tm-notification-settings__cell').first()).toBeVisible();
  await scan(page);
  await preferences.getByRole('button').last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // --- The access page: a holder's By user tab, then the page with no permission chosen ---
  await page.goto('/1/access?resource=acme.SalesInvoice&action=Save');
  await page.locator('a.tm-access-page-body__name').first().click();
  await expect(page).toHaveURL(/tab=user/);
  await expect(page.getByRole('tabpanel').getByRole('listitem').first()).toBeVisible();
  await scan(page);
  await page.goto('/1/access');
  await expect(page.getByRole('tablist')).toBeVisible();
  await scan(page);

  // --- My settings: Language & region, Display and Notifications ---
  for (const section of ['region', 'display', 'notifications']) {
    await page.goto(`/1/me/${section}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('tm-skeleton')).toHaveCount(0);
    await scan(page);
  }
}

test.describe('the stock admin pages under axe', () => {
  test.describe('light', () => {
    test.use({ colorScheme: 'light' });

    test('a user, the settings, the access page, my profile and a center', async ({
      page,
      cast,
      text,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const client = await openTenant(page, cast.admin);
      await scanSubset(page, client, text);
    });
  });

  // --- The nightly battery, in both themes ---
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`the whole battery, ${theme}`, () => {
      test.use({ colorScheme: theme });

      test(`every admin page, tab, dialog, popup, notice and empty state @nightly`, async ({
        page,
        cast,
        text,
        lang,
      }) => {
        test.slow();
        await page.setViewportSize({ width: 1440, height: 900 });
        const client = await openTenant(page, cast.admin);
        await scanSubset(page, client, text);
        await scanRest(page, client, text, lang);
      });
    });
  }
});
