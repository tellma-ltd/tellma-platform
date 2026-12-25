// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { expectNoAxeViolations } from '@tellma/core-testing/e2e';

import { ADMIN_TEXT, permissionCell } from '../support/admin';
import { ACME_TENANTS, type AcmeLanguage, type AcmeText, expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';
import { animationsFinished } from '../support/entity';

// The stock admin pages under axe (spec 0032 §13, §14, WCAG AA), in each
// project's direction. The pull-request tier scans a subset in the light
// theme: the sample New user's page with its memberships, the Invoicing
// settings with Acme's own body, in view and edit mode, the access
// page's holders of a permission, My settings' profile, and a center in
// Acme's own layout. The nightly tier scans the whole battery in the light
// and the dark theme: that subset, then the users' search page, a role's
// permissions with a Filter cell's popup open and its members, a built-in
// schedule's page with its status aside, the General
// tab with its language confirmation and its step-up notice, a generic
// category tab with a setting's picker popup open in edit mode, the New
// user's Period pane open in view mode, the Invite and Preferences dialogs,
// the access page's By user tab and its empty state, the Exports and
// Imports pages with no rows, and My settings' Language & region, Display
// and Notifications sections. The Exports and Imports pages' empty states
// are also a pull-request flow of their own, in the light theme. The credentials
// dialogs are scanned where a service account is made, by the users flow, in
// the light theme on PR and in the dark one nightly. No flow saves: every
// edit is cancelled.

/** The Sales settings' key whose picker popup the battery scans open. */
const PICKER_SETTING = 'acme.sales.defaultCurrencyId';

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

  // --- The Invoicing settings, in view mode and then in edit mode, left unsaved ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
  await expect(page.locator('.acme-invoicing-tab__preview')).toBeVisible();
  // Edit may still show inactive, with its reason, as the page loads: the scan reads it once enabled.
  await expect(page.locator(DETAILS.edit)).toBeEnabled();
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
  await expect(page.locator(DETAILS.edit)).toBeEnabled();
  await scan(page);

  // --- A center, in Acme's own layout ---
  const [center] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
  await page.goto(`/1/centers/${String(center)}`);
  await landed(page);
  await scan(page);
}

/**
 * Scans the Exports and Imports pages while they have no rows: each one's
 * empty state, worded where its rows come from.
 *
 * @param page - The page, signed in as an administrator.
 * @param lang - The project's language.
 */
async function scanTransfers(page: Page, lang: AcmeLanguage): Promise<void> {
  const words = ADMIN_TEXT[lang];
  for (const [path, sentence] of [
    ['exports', words.exportsEmpty],
    ['imports', words.importsEmpty],
  ] as const) {
    await page.goto(`/1/${path}`);
    await expect(page.locator('tm-search-state tm-empty-state')).toContainText(sentence);
    await scan(page);
  }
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
  await (await permissionCell(permissions.locator('[role="row"]').nth(1), 'filter')).click();
  await page.keyboard.press('F2');
  await expect(page.locator('[data-tm-popup]')).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tm-popup]')).toBeHidden();
  await page.getByRole('tab').nth(1).click();
  await expect(page.locator('tm-role-members')).toBeVisible();
  await scan(page);

  // --- The built-in notification retention schedule: its badge, its locked fields' view and its status aside ---
  await page.goto('/1/schedules/2');
  await landed(page);
  await expect(page.locator('tm-schedule-status')).toBeVisible();
  await scan(page);

  // --- The General settings: view mode, then a content language's confirmation and the step-up notice ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/general`);
  // Edit shows disabled while the page's record loads, then turns enabled with a colour transition: a scan
  // started while it is still disabled finds no transition to wait for and reads it mid-change.
  await expect(page.locator(DETAILS.edit)).toBeEnabled();
  await scan(page);
  await page.locator(DETAILS.edit).click();
  const panel = page.locator('[data-tm-settings-section="general"]');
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

  // --- A category tab with no body of the distribution's own, then a setting's picker popup in edit mode ---
  await page.goto(`/${ACME_TENANTS.sandbox}/settings/sales`);
  await expect(page.locator('[data-tm-setting]').first()).toBeVisible();
  // Edit may still show inactive, with its reason, as the tab loads; an inactive control has no
  // contrast floor, and axe rates it all the same, so the scan reads Edit once it is enabled.
  await expect(page.locator(DETAILS.edit)).toBeEnabled();
  await scan(page);
  await page.locator(DETAILS.edit).click();
  const picker = page.locator(`[data-tm-setting="${PICKER_SETTING}"]`).getByRole('combobox');
  await picker.click();
  await picker.pressSequentially('U');
  await expect(page.getByRole('option').first()).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await page.locator(DETAILS.cancel).click();
  // A typed search changes no value, so Cancel may leave at once or ask first.
  const discard = page.getByRole('alertdialog').getByRole('button', { name: text.discard });
  await expect(page.locator(DETAILS.edit).or(discard)).toBeVisible();
  if (await discard.isVisible()) {
    await discard.click();
  }
  await expect(page.locator(DETAILS.edit)).toBeVisible();

  // --- The Invite dialog on the New user, cancelled ---
  const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
  await page.goto(`/1/users/${String(user)}`);
  await landed(page);

  // --- The New user's Period pane, read-only in view mode, from F2 on a membership's Period cell ---
  await page
    .locator('tm-user-memberships [role="row"]')
    .nth(1)
    .locator('[role="gridcell"]')
    .nth(1)
    .click();
  await page.keyboard.press('F2');
  await expect(page.locator('[data-tm-popup]')).toBeVisible();
  await scan(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tm-popup]')).toBeHidden();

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

  // --- The Exports and Imports pages, with no rows ---
  await scanTransfers(page, lang);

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

    test('the Exports and Imports pages with no rows, each saying where its rows come from', async ({
      page,
      cast,
      lang,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openTenant(page, cast.admin);
      await scanTransfers(page, lang);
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
