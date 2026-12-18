// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';

import { saveStepped, withPasskey } from '../support/admin';
import { expect, test } from '../support/acme';
import { DETAILS } from '../support/details';
import { LANGUAGES_TENANT } from '../support/tenant-languages';

// The flows that change a tenant's content languages (spec 0032 §5.5, §7.5,
// §13, §14). A language change reshapes every name field of the tenant, so
// they run in a tenant of their own, administered by a principal of their
// own, which no other flow signs in to; and one at a time, in the English
// project alone, since both projects would otherwise change the same
// tenant's languages at once.
//
// The first adds a second language from the General settings, which asks
// nothing for an empty position, and the name field in that language
// appears once the save lands. The second is the drift fixture and its
// marker: a role whose filter names the language-gated twin of the tenant's
// last language, saved while the tenant has it, then the language removed
// after its confirmation, after which the role's permissions grid says the
// permission is not in effect. Acme offers two languages, so that twin is
// Name2, where spec 0032 §14 words the fixture with Name3: the drift is the
// same. A General save is a sensitive securable's (spec 0014 §4.3), so each
// flow's first save steps up with the administrator's passkey. Each flow
// first brings the tenant back to the languages it starts from, so a rerun
// on a kept database finds what it expects.

/** The tenant's General settings page. */
const GENERAL = `/${LANGUAGES_TENANT.id}/settings/general`;

/** The option of Arabic, named in itself. */
const ARABIC = 'العربية';

/** The option of an empty second language. */
const NONE = 'None';

/** The settings page's words the flows match. */
const WORDS = {
  /** The language confirmation's confirming button. */
  changeLanguages: 'Change languages',
  /** The permissions grid's banner over one permission that grants nothing. */
  drift: "1 permission isn't in effect. Fix or remove it.",
  /** The customers' resource label. */
  customers: 'Customers',
  /** The Read action's label. */
  read: 'Read',
  /** The expression editor's status when the check finds nothing wrong. */
  noProblems: 'No problems',
} as const;

/** A filter on customers that names the name in the tenant's second language. */
const NAME2_FILTER = "Name2 = 'E2E'";

/**
 * A content language's combobox on the General settings page, in edit mode.
 *
 * @param page - The page.
 * @param member - The position's member, such as `SecondaryLanguage`.
 * @returns Its locator.
 */
function languageBox(page: Page, member: string): Locator {
  return page.locator(`[data-tm-field="${member}"]`).getByRole('combobox');
}

/**
 * Picks a content language's option, then answers the confirmation a change
 * from a filled position asks for; a language added to an empty position
 * asks nothing.
 *
 * @param page - The page, in edit mode.
 * @param member - The position's member.
 * @param option - The option's name.
 * @param asks - Whether the change asks for confirmation.
 */
async function pickLanguage(
  page: Page,
  member: string,
  option: string,
  asks: boolean,
): Promise<void> {
  await languageBox(page, member).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  const confirm = page.getByRole('button', { name: WORDS.changeLanguages, exact: true });
  if (asks) {
    await confirm.click();
  }
  await expect(confirm).toHaveCount(0);
  await expect(languageBox(page, member)).toHaveText(option);
}

/**
 * Sets the tenant's second language from the General settings page, saving
 * when it differs, and ends in view mode.
 *
 * @param page - The page, on the General settings, in view mode, its context holding a passkey.
 * @param secondary - The second language's option.
 */
async function setSecondary(page: Page, secondary: string): Promise<void> {
  await page.locator(DETAILS.edit).click();
  const current = ((await languageBox(page, 'SecondaryLanguage').textContent()) ?? '').trim();
  if (current === secondary) {
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    return;
  }
  // Only clearing a language asks; adding one to the empty position does not.
  await pickLanguage(page, 'SecondaryLanguage', secondary, current !== NONE);
  expect((await saveStepped(page, 'settings', 'en')).status()).toBe(200);
  await expect(page.locator(DETAILS.edit)).toBeVisible();
}

test.describe("a tenant's content languages", () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeEach(({ lang }) => {
    test.skip(lang !== 'en', "The languages tests' tenant is the English project's alone.");
  });

  test('adds a content language, whose name field then appears', async ({ page }) => {
    // The warm-up, the passkey and the step-up come before the flow itself.
    test.slow();
    await withPasskey(page, LANGUAGES_TENANT.admin, GENERAL);
    await setSecondary(page, NONE);
    const second = page.locator('[data-tm-field="Name2"]');
    await expect(second).toHaveCount(0);

    // --- A language for the empty second position: asked nothing, and no field yet ---
    await page.locator(DETAILS.edit).click();
    await pickLanguage(page, 'SecondaryLanguage', ARABIC, false);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(second).toHaveCount(0);

    // --- The save lands, and the name field in the new language appears ---
    expect((await saveStepped(page, 'settings', 'en')).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await expect(second).toBeVisible();
    await page.locator(DETAILS.edit).click();
    await expect(second.locator('input')).toBeEditable();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  });

  test('marks the drift of a filter saved under a language the tenant has since removed', async ({
    page,
  }) => {
    // Two settings saves, a role save and the step-up between them.
    test.slow();
    await withPasskey(page, LANGUAGES_TENANT.admin, GENERAL);

    // --- The fixture: two languages, and a role whose filter names the name in the second one ---
    await setSecondary(page, ARABIC);
    await page.goto(`/${LANGUAGES_TENANT.id}/roles/new`);
    const roleName = `E2E drift ${Date.now()}`;
    await page.locator('[data-tm-field="Name"] input').first().fill(roleName);
    const permissions = page.locator('tm-role-permissions');
    // Enter opens a cell's picker: the status column comes first.
    await permissions
      .locator('.tm-grid__row--placeholder')
      .locator('[role="gridcell"]')
      .nth(1)
      .click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${WORDS.customers}`, 'u') })
      .first()
      .click();
    const row = permissions.locator('[role="row"]').filter({ hasText: WORDS.customers }).first();
    await row.locator('[role="gridcell"]').nth(2).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${WORDS.read}`, 'u') })
      .first()
      .click();
    await row.locator('[role="gridcell"]').nth(3).click();
    await page.keyboard.press('Enter');
    const editor = page.locator('[data-tm-popup] textarea.tm-expression-editor__input');
    await editor.fill(NAME2_FILTER);
    await expect(page.locator('[data-tm-popup] .tm-expression-editor__status-text')).toHaveText(
      WORDS.noProblems,
    );
    await page.keyboard.press('Control+Enter');
    expect((await saveStepped(page, 'roles', 'en')).status()).toBe(200);
    await expect(page).not.toHaveURL(/\/roles\/new/);
    const role = new URL(page.url()).pathname;
    const drift = permissions.locator('.tm-role-permissions__drift');
    await expect(row).toContainText(NAME2_FILTER);
    await expect(drift).toHaveCount(0);

    // --- The second language removed, after its confirmation ---
    await page.goto(GENERAL);
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await setSecondary(page, NONE);

    // --- The role's permission is in drift: the banner says so, and the filter stays as saved ---
    await page.goto(role);
    await expect(drift).toHaveText(WORDS.drift);
    await expect(permissions.locator('[role="row"]').filter({ hasText: NAME2_FILTER })).toHaveCount(
      1,
    );
  });
});
