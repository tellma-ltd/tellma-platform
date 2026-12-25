// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { gridRows } from '../support/entity';
import { searchField } from '../support/search';
import { sessionButton, SHELL_TEXT } from '../support/shell';
import {
  composeReady,
  expectReviewed,
  openCreditReview,
  openCustomers,
  openSupport,
  sendRequest,
  SUPPORT_TEXT,
  supportDialog,
  uniqueMessage,
} from '../support/support';

// Keyboard use of the support tools (spec 0026 §8.3, §12, §14): the copy
// shortcut works from anywhere, a field included; the support dialog opens
// from the session menu by keyboard with the focus in its message, keeps
// the focus inside, and gives it back on Escape; the Support requests grid
// is one tab stop moved through with the arrow keys; and the credit-review
// page's Run review runs from its shortcut.

/** The copy shortcut's chord, as Playwright presses it. */
const COPY_KEYS = 'ControlOrMeta+Alt+Shift+D';

/**
 * Whether the focus is inside an element.
 *
 * @param scope - The element.
 * @returns True when the focused element is it or inside it.
 */
function holdsFocus(scope: Locator): Promise<boolean> {
  return scope.evaluate((element) => element.contains(document.activeElement));
}

/**
 * Presses a key until the focused element's text matches, at most a few times.
 *
 * @param page - The page.
 * @param key - The key.
 * @param text - The text the focused element shows.
 */
async function pressUntilFocused(page: Page, key: string, text: string): Promise<void> {
  for (let step = 0; step < 12; step++) {
    const focused = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
    if (focused.startsWith(text)) {
      return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`No ${key} press focused "${text}".`);
}

test.describe('keyboard and support', () => {
  // The worker's install would hold the lazy chunks these flows open. None of them is about the worker.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
  });

  test('the copy shortcut works inside a field and leaves its text alone', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openCustomers(page);
    const field = searchField(page);
    await field.focus();
    await page.keyboard.type('abc');

    await page.keyboard.press(COPY_KEYS);

    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toMatch(/^.+ diagnostics · /);
    await expect(field).toHaveValue('abc');
    await expect(field).toBeFocused();
  });

  test('Report a problem opens by keyboard with the focus in its message, keeps the focus, and gives it back on Escape', async ({
    page,
    lang,
  }) => {
    await openCustomers(page);
    const session = sessionButton(page, lang);
    await session.focus();

    // --- The session menu, then Report a problem, all by keyboard ---
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: SHELL_TEXT[lang].menu })).toBeVisible();
    await pressUntilFocused(page, 'ArrowDown', SHELL_TEXT[lang].reportProblem);
    await page.keyboard.press('Enter');
    const dialog = await composeReady(page, lang);

    // --- Tab and Shift+Tab keep the focus inside ---
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press('Tab');
      expect(await holdsFocus(dialog)).toBe(true);
    }
    for (let step = 0; step < 4; step++) {
      await page.keyboard.press('Shift+Tab');
      expect(await holdsFocus(dialog)).toBe(true);
    }

    // --- Escape closes it, and the focus returns to where the user started ---
    await page.keyboard.press('Escape');
    await expect(supportDialog(page, lang)).toHaveCount(0);
    await expect(session).toBeFocused();
  });

  test('the Support requests grid is one tab stop, moved through with the arrow keys', async ({
    page,
    lang,
  }) => {
    // --- A request of the user's own, so the grid has a row ---
    await openCustomers(page);
    const dialog = await openSupport(page, lang);
    const message = uniqueMessage('Keyboard');
    await dialog.getByRole('textbox', { name: SUPPORT_TEXT[lang].message }).fill(message);
    await sendRequest(page, dialog, lang);
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);

    // --- Tab reaches the grid once ---
    await page.goto('/1/support-requests');
    await expect(gridRows(page).filter({ hasText: message })).toHaveCount(1);
    const grid = page.getByRole('grid');
    await searchField(page).focus();
    for (let step = 0; step < 30 && !(await holdsFocus(grid)); step++) {
      await page.keyboard.press('Tab');
    }
    expect(await holdsFocus(grid)).toBe(true);

    // --- An arrow moves within it ---
    const at = (): Promise<string> =>
      page.evaluate(() => {
        const active = document.activeElement!;
        return `${active.closest('[role="row"]')?.getAttribute('aria-rowindex')}:${active.closest('[role="gridcell"], [role="columnheader"], [role="rowheader"]')?.getAttribute('aria-colindex')}`;
      });
    const first = await at();
    await page.keyboard.press(lang === 'ar' ? 'ArrowLeft' : 'ArrowRight');
    expect(await at()).not.toBe(first);
    expect(await holdsFocus(grid)).toBe(true);

    // --- One more Tab leaves it ---
    await page.keyboard.press('Tab');
    expect(await holdsFocus(grid)).toBe(false);
  });

  test("Run review's shortcut runs the review, as its button names it", async ({ page, lang }) => {
    const run = await openCreditReview(page, lang, 1);
    await expect(run).toHaveAttribute('aria-keyshortcuts', /^(Control|Meta)\+Shift\+A$/);
    await page.locator('main h1').focus();

    await page.keyboard.press('ControlOrMeta+Shift+A');

    await expectReviewed(page);
  });
});
