// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { saveStepped, withPasskey } from '../support/admin';
import { type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS } from '../support/details';
import { storeLanguage } from '../support/shell';
import { LANGUAGES_TENANTS } from '../support/tenant-languages';

// The flows that change a tenant's content languages (spec 0032 §5.5, §7.5,
// §13, §14). A language change reshapes every name field of the tenant, so
// they run in a tenant of their own, administered by a principal of their
// own, which no other flow signs in to: each project has its own tenant and
// administrator, whose account reads the project's language, so the two
// projects never change one tenant's languages at once; and within a project
// they run one at a time. Each tenant's first language is its project's, and
// the administrator, whom provisioning gives the distribution's first
// language in the tenant, first stores the project's, so the pages read in it
// throughout; the second language the flows add and remove is the other one.
//
// The first adds a second language from the General settings, which asks
// nothing for an empty position, and the name field in that language
// appears once the save lands. The second is the drift fixture and its
// marker: a role whose filter names the language-gated twin of the tenant's
// last language, saved while the tenant has it, then the language removed
// after its confirmation, after which the role's permissions grid says the
// permission is not in effect, and the row's marker says why: its filter is
// no longer valid. Acme offers two languages, so that twin is
// Name2, where spec 0032 §14 words the fixture with Name3: the drift is the
// same. A General save is a sensitive securable's (spec 0014 §4.3), so each
// flow's first save steps up with the administrator's passkey. Each flow
// first brings the tenant back to the languages it starts from, so a rerun
// on a kept database finds what it expects.

/**
 * A tenant's General settings page.
 *
 * @param tenant - The tenant's id.
 * @returns Its path.
 */
function general(tenant: number): string {
  return `/${tenant}/settings/general`;
}

/** The page's words the flows match, in a project's language. */
interface LanguagesText {
  /** The option of the language the flows add second, the project's other one, named in itself. */
  readonly second: string;
  /** The option of an empty second language. */
  readonly none: string;
  /** A details page's Cancel. */
  readonly cancel: string;
  /** The language confirmation's confirming button. */
  readonly changeLanguages: string;
  /** The permissions grid's banner over one permission that grants nothing. */
  readonly drift: string;
  /** The start of a drifted row's reason when its filter is no longer valid. */
  readonly filterInvalid: RegExp;
  /** The customers' resource label. */
  readonly customers: string;
  /** The Read action's label. */
  readonly read: string;
  /** The expression editor's status when the check finds nothing wrong. */
  readonly noProblems: string;
}

/** The words in each language, as the platform's strings and the server's labels word them. */
const LANGUAGES_TEXT: Readonly<Record<AcmeLanguage, LanguagesText>> = {
  en: {
    second: 'العربية',
    none: 'None',
    cancel: 'Cancel',
    changeLanguages: 'Change languages',
    drift: "1 permission isn't in effect. Fix or remove it.",
    filterInvalid: /^The filter isn’t valid:/u,
    customers: 'Customers',
    read: 'Read',
    noProblems: 'No problems',
  },
  ar: {
    second: 'English',
    none: 'لا شيء',
    cancel: 'إلغاء',
    changeLanguages: 'تغيير اللغات',
    drift: 'صلاحية واحدة غير سارية. أصلحها أو أزلها.',
    filterInvalid: /^عامل التصفية غير صالح:/u,
    customers: 'العملاء',
    read: 'قراءة',
    noProblems: 'لا توجد مشكلات',
  },
};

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
 * @param words - The project's words.
 * @param member - The position's member.
 * @param option - The option's name.
 * @param asks - Whether the change asks for confirmation.
 */
async function pickLanguage(
  page: Page,
  words: LanguagesText,
  member: string,
  option: string,
  asks: boolean,
): Promise<void> {
  await languageBox(page, member).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  const confirm = page.getByRole('button', { name: words.changeLanguages, exact: true });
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
 * @param lang - The project's language.
 * @param secondary - The second language's option, named in itself.
 */
async function setSecondary(page: Page, lang: AcmeLanguage, secondary: string): Promise<void> {
  const words = LANGUAGES_TEXT[lang];
  await page.locator(DETAILS.edit).click();
  const current = ((await languageBox(page, 'SecondaryLanguage').textContent()) ?? '').trim();
  if (current === secondary) {
    await page.getByRole('button', { name: words.cancel, exact: true }).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    return;
  }
  // Only clearing a language asks; adding one to the empty position does not.
  await pickLanguage(page, words, 'SecondaryLanguage', secondary, current !== words.none);
  expect((await saveStepped(page, 'settings', lang)).status()).toBe(200);
  await expect(page.locator(DETAILS.edit)).toBeVisible();
}

/**
 * Signs in as the project's languages tester, stores the project's language
 * as the tester's own in the tenant, then opens the tenant's General
 * settings with a passkey for the step-up.
 *
 * @param page - The page.
 * @param lang - The project's language.
 */
async function openInOwnLanguage(page: Page, lang: AcmeLanguage): Promise<void> {
  const tenant = LANGUAGES_TENANTS[lang];
  await signInAs(page, tenant.admin);
  await storeLanguage(page, lang, tenant.id);
  await withPasskey(page, tenant.admin, general(tenant.id));
  await expect(page.locator('html')).toHaveAttribute('lang', new RegExp(`^${lang}\\b`, 'u'));
}

test.describe("a tenant's content languages", () => {
  test.describe.configure({ mode: 'serial' });

  test('adds a content language, whose name field then appears', async ({ page, lang }) => {
    // The warm-up, the passkey and the step-up come before the flow itself.
    test.slow();
    const words = LANGUAGES_TEXT[lang];
    const tenant = LANGUAGES_TENANTS[lang];
    await openInOwnLanguage(page, lang);
    await setSecondary(page, lang, words.none);
    const second = page.locator('[data-tm-field="Name2"]');
    await expect(second).toHaveCount(0);

    // --- A language for the empty second position: asked nothing, and no field yet ---
    await page.locator(DETAILS.edit).click();
    await pickLanguage(page, words, 'SecondaryLanguage', words.second, false);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(second).toHaveCount(0);

    // --- The save lands, and the name field in the new language appears ---
    expect((await saveStepped(page, 'settings', lang)).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await expect(second).toBeVisible();
    await page.locator(DETAILS.edit).click();
    await expect(second.locator('input')).toBeEditable();
    await page.getByRole('button', { name: words.cancel, exact: true }).click();
  });

  test('marks the drift of a filter saved under a language the tenant has since removed', async ({
    page,
    lang,
  }) => {
    // Two settings saves, a role save and the step-up between them.
    test.slow();
    const words = LANGUAGES_TEXT[lang];
    const tenant = LANGUAGES_TENANTS[lang];
    await openInOwnLanguage(page, lang);

    // --- The fixture: two languages, and a role whose filter names the name in the second one ---
    await setSecondary(page, lang, words.second);
    await page.goto(`/${tenant.id}/roles/new`);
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
      .getByRole('option', { name: new RegExp(`^${words.customers}`, 'u') })
      .first()
      .click();
    const row = permissions.locator('[role="row"]').filter({ hasText: words.customers }).first();
    await row.locator('[role="gridcell"]').nth(2).click();
    await page.keyboard.press('Enter');
    await page
      .getByRole('option', { name: new RegExp(`^${words.read}`, 'u') })
      .first()
      .click();
    await row.locator('[role="gridcell"]').nth(3).click();
    await page.keyboard.press('Enter');
    const editor = page.locator('[data-tm-popup] textarea.tm-expression-editor__input');
    await editor.fill(NAME2_FILTER);
    await expect(page.locator('[data-tm-popup] .tm-expression-editor__status-text')).toHaveText(
      words.noProblems,
    );
    await page.keyboard.press('Control+Enter');
    expect((await saveStepped(page, 'roles', lang)).status()).toBe(200);
    await expect(page).not.toHaveURL(/\/roles\/new/);
    const role = new URL(page.url()).pathname;
    const drift = permissions.locator('.tm-role-permissions__drift');
    const saved = permissions.locator('[role="row"]').filter({ hasText: NAME2_FILTER });
    const marker = saved.locator('.tm-role-permissions__marker');
    await expect(saved).toHaveCount(1);
    await expect(drift).toHaveCount(0);
    await expect(marker).toHaveCount(0);

    // --- The second language removed, after its confirmation ---
    await page.goto(general(tenant.id));
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await setSecondary(page, lang, words.none);

    // --- The role's permission is in drift: the banner says so, the row's marker says its filter is no longer valid, and the filter stays as saved ---
    await page.goto(role);
    await expect(drift).toHaveText(words.drift);
    await expect(saved).toHaveCount(1);
    // The marker's icon carries the reason as its name; its drawing inside is an image too.
    await expect(marker.locator('tm-icon[role="img"]')).toHaveAccessibleName(words.filterInvalid);
  });
});
