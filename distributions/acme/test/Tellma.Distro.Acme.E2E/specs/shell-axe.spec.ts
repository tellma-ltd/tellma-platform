// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { expectNoAxeViolations, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  AA_TEXT_CONTRAST,
  SHELL_TEXT,
  type StoredPin,
  closeHeld,
  contrastOf,
  launcherField,
  openSessionMenu,
  pinnedBar,
  servePins,
  sessionButton,
} from '../support/shell';

// The shell's overlays under axe (spec 0027 §13, §14 WCAG AA): in the light
// and the dark theme, and in each project's direction, the page passes with
// the launcher open, the session menu, the sandbox marker's popover, the pin
// popover, and each of the shell's dialogs: About, the keyboard shortcuts,
// Report a problem and Manage pins; and at a phone's width, the launcher's
// sheet, the session menu, the pinned bar's More menu, and the sandbox
// marker's circle and its popover. The sync serves a
// pin to a page the tenant no longer has, locked in Manage pins, and at the
// phone's width a dozen more, so the locked one goes into More. The pin
// popover pins the routed page
// on the device; its write to the server is held unanswered, and the flow
// ends by deleting the user's pins, so the user's stored pins never change.
// The secondary texts an axe scan leaves unrated, the session menu's email
// and the locked row's reason, are measured from their computed colors.

/** The themes. */
const THEMES = ['light', 'dark'] as const;

/** A pin to a page the tenant does not have, which shows locked. */
const LOCKED: StoredPin = {
  id: 'retired1',
  url: 'retired-report',
  title: 'Retired report',
};

/** A dozen searches of Centers, then the locked pin, which goes into More at a phone's width. */
const MANY: readonly StoredPin[] = [
  ...Array.from({ length: 12 }, (_, index) => ({
    id: `axepins${'abcdefghijkl'[index]}`,
    url: `centers#d=${Buffer.from(JSON.stringify({ filter: `Id = ${index + 1}` })).toString('base64url')}`,
    title: `Centers of the northern region, desk ${index + 1}`,
  })),
  LOCKED,
];

/**
 * Serves the pins, then stores both tenants' documents on the device.
 *
 * @param page - The signed-in page.
 * @param pins - The served pins.
 */
async function start(page: Page, pins: readonly StoredPin[]): Promise<void> {
  await servePins(page, pins);
  await warmUp(page, '/2');
  await warmUp(page, '/1');
}

/** A phone's width, below sm. */
const PHONE = { width: 390, height: 800 } as const;

/**
 * Checks that a secondary text reads at AA contrast against what is drawn behind it.
 *
 * @param text - The text's element.
 */
async function expectReadable(text: Locator): Promise<void> {
  await expect(text).toBeVisible();
  expect(await contrastOf(text)).toBeGreaterThanOrEqual(AA_TEXT_CONTRAST);
}

/**
 * Scans the page with an overlay open, then closes it with Escape.
 *
 * @param page - The page.
 * @param overlay - The open overlay, to wait for before the scan and after Escape.
 */
async function scanThenClose(page: Page, overlay: Locator): Promise<void> {
  await expect(overlay).toBeVisible();
  // The overlay's entrance has finished: mid-fade, its text would read as faded as it is drawn.
  await page.evaluate(() =>
    Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(overlay).toBeHidden();
}

/**
 * Opens one of the session menu's dialogs.
 *
 * @param page - The page.
 * @param lang - The project's language.
 * @param row - The row's name, which is the dialog's too.
 * @returns The open dialog.
 */
async function openDialog(page: Page, lang: AcmeLanguage, row: string): Promise<Locator> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: new RegExp(`^${row}`) }).click();
  return page.getByRole('dialog', { name: row });
}

test.describe('the shell under axe', () => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test.beforeEach(async ({ page, cast }) => {
        await signInAs(page, cast.user);
      });

      // The page closes while its writes are still held, so the writes it
      // flushes as it goes never reach the user's stored preferences.
      test.afterEach(async ({ page }) => {
        await closeHeld(page);
      });

      test('the launcher, the session menu, the marker and the pin popovers and every dialog pass axe', async ({
        page,
        lang,
      }) => {
        const text = SHELL_TEXT[lang];
        // The locked pin alone: the customers' page pins anew, and its chip shows with its popover.
        await start(page, [LOCKED]);
        // --- The tenant's overlays ---
        await page.goto('/1/customers');
        await expect(sessionButton(page, lang)).toBeVisible();
        await page.keyboard.press('ControlOrMeta+K');
        await expect(launcherField(page)).toBeFocused();
        await scanThenClose(page, page.getByRole('listbox'));

        const menu = await openSessionMenu(page, lang);
        await expectReadable(page.locator('.tm-session-menu .tm-session-menu__email'));
        await scanThenClose(page, menu);

        for (const row of [text.about, text.shortcuts, text.reportProblem]) {
          await scanThenClose(page, await openDialog(page, lang, row));
        }

        await pinnedBar(page).getByRole('button', { name: text.pinThisPage }).click();
        await scanThenClose(page, page.locator('.tm-pin-overlays__popover'));

        await pinnedBar(page).getByRole('button', { name: text.managePins }).click();
        const manage = page.getByRole('dialog', { name: text.managePins });
        await expectReadable(manage.locator('.tm-manage-pins__revoked').first());
        await scanThenClose(page, manage);

        // --- The sandbox's marker ---
        await page.goto('/2');
        const marker = page.locator('tm-app-bar .tm-app-bar__marker[data-tm-marker="sandbox"]');
        await marker.click();
        await expect(marker).toHaveAttribute('aria-expanded', 'true');
        await scanThenClose(page, page.getByRole('dialog'));
      });

      test("at a phone's width, the launcher's sheet, the session menu, More and the marker pass axe @quarantine", async ({
        page,
        lang,
      }) => {
        await start(page, MANY);
        await page.setViewportSize(PHONE);
        await page.goto('/1/customers');
        await expect(sessionButton(page, lang)).toBeVisible();

        await page.locator('tm-app-bar .tm-app-bar__narrow-search').click();
        await expect(page.locator('.tm-launcher__sheet')).toBeVisible();
        await scanThenClose(page, page.getByRole('listbox'));

        const menu = await openSessionMenu(page, lang);
        await expectReadable(page.locator('.tm-session-menu .tm-session-menu__email'));
        await scanThenClose(page, menu);

        // --- The pinned bar's More menu, holding the locked pin ---
        await pinnedBar(page).locator('[data-tm-pin="more"]').click();
        await scanThenClose(page, page.getByRole('menu').filter({ hasText: LOCKED.title }));

        // --- The sandbox's marker, a circle below sm, then its popover ---
        await page.goto('/2');
        const marker = page.locator('tm-app-bar .tm-app-bar__marker[data-tm-marker="sandbox"]');
        await expect(marker).toBeVisible();
        await expectNoAxeViolations(page);
        await marker.click();
        await expect(marker).toHaveAttribute('aria-expanded', 'true');
        await scanThenClose(page, page.getByRole('dialog'));
      });
    });
  }
});
