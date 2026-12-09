// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { expectNoAxeViolations, signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  animationsFinished,
  expressionEditor,
  fillChecked,
  holdUserWrites,
  openColumnEditor,
  openColumnFilter,
  openExpressionForm,
  openFilters,
  openReadingClient,
  queryIds,
  releaseUserWrites,
  settleSearch,
} from '../support/entity';

// The entity parts under axe (spec 0029 §18 WCAG AA): in the light and the
// dark theme, and in each project's direction, the page passes with the
// column editor open on its path tree and its expression form, the Filters
// popup with a problem and its list of problems open, a column filter, and
// an entity picker's list with its footer rows. The column writes are held
// from the user's stored preferences, and the picker's edit is cancelled.

/** The themes. */
const THEMES = ['light', 'dark'] as const;

/**
 * Scans the page with an overlay open, once its entrance has finished,
 * then closes it with Escape, which first closes what the overlay holds
 * open, such as a form.
 *
 * @param page - The page.
 * @param overlay - The open overlay.
 */
async function scanThenClose(page: Page, overlay: Locator): Promise<void> {
  await expect(overlay).toBeVisible();
  // Mid-fade, a text reads as faded as it is drawn.
  await animationsFinished(page);
  await expectNoAxeViolations(page);
  for (let presses = 0; presses < 3 && (await overlay.isVisible()); presses++) {
    await page.keyboard.press('Escape');
  }
  await expect(overlay).toBeHidden();
}

/**
 * Opens the customers' Filters popup with a filter that has two problems,
 * and the list of them.
 *
 * @param page - The page.
 * @param lang - The project's language.
 * @returns The list of problems.
 */
async function problemsOpen(page: Page, lang: AcmeLanguage): Promise<Locator> {
  const parts = expressionEditor(await openFilters(page));
  await fillChecked(page, parts, 'Foo = 1 and Bar = 2', lang);
  await parts.more.click();
  return page.locator('.tm-expression-editor__problem-item').first();
}

test.describe('the entity parts under axe', () => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test.beforeEach(async ({ page, cast }) => {
        await signInAs(page, cast.admin);
        await holdUserWrites(page.context());
      });

      // The page closes while the column writes are held, so none reaches the user's stored preferences.
      test.afterEach(async ({ page }) => {
        await releaseUserWrites(page);
      });

      // Quarantined: the column editor, once shown, held no Add expression button for the click, in
      // chromium-ar on the Linux runner.
      test('the column editor, the Filters popup with its problems and a column filter pass axe @quarantine', async ({
        page,
        lang,
      }) => {
        await settleSearch(page, 'customers', () =>
          page.goto('/1/customers?cols=Code,Name,CreditLimit'),
        );

        // --- The column editor, its tree and its expression form with a typed expression ---
        const editor = await openColumnEditor(page);
        const parts = await openExpressionForm(editor);
        await fillChecked(page, parts, 'CreditLimit * 2', lang);
        await scanThenClose(page, editor);

        // --- The Filters popup, with the list of its problems open ---
        const problem = await problemsOpen(page, lang);
        await scanThenClose(page, problem);
        await page.keyboard.press('Escape');
        await expect(page.locator('tm-search-filters-form')).toBeHidden();

        // --- A number column's filter, its between pair shown ---
        const panel = await openColumnFilter(page, 'CreditLimit');
        await scanThenClose(page, panel);
      });

      test("an entity picker's list with its footer rows passes axe", async ({ page, text }) => {
        const client = await openReadingClient(page, '/1');
        const [retail] = await queryIds(page, client, 'centers', "Code = 'BU-RTL'");
        await page.goto(`/1/centers/${retail}`);
        await page.getByRole('button', { name: text.edit, exact: true }).click();
        await page.locator('[data-tm-field="ParentId"] input[role="combobox"]').click();
        await expect(page.locator('.tm-entity-picker__action').first()).toBeVisible();
        await scanThenClose(page, page.getByRole('listbox'));
        await page.getByRole('button', { name: text.cancel, exact: true }).click();
        await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();
      });
    });
  }
});
