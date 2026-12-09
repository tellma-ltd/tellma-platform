// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { droppedTo } from '../support/admin';
import { type AcmeLanguage, expect, test } from '../support/acme';
import { DETAILS, field, firstRow, landed, latinDigits, openTenant } from '../support/details';
import { openSessionMenu, pinnedBar } from '../support/shell';

// My settings against the real server (spec 0032 §8, §14): the steward
// saves a field of its own profile, whose save sends the members a member
// may change; the user's Notifications section sends a test message by
// email, which reaches the e2e host's mail drop addressed to the user (spec
// 0028 §10.3); and Account opens the identity server's page in a new tab.
// The auditor, whom no other flow edits, then runs the flows that change its
// own preferences, one at a time and each put back: a calendar switched from
// the session menu while Profile is in edit mode, whose Save then lands with
// no conflict; a region change re-formatting a date the app already shows;
// and the theme and the pinned bar from Display. The profile flow edits the
// steward's contact number, which no other flow reads. Both projects run
// every flow, each with principals whose accounts read its language.

/** The Notifications section's test result once the message is handed over, by language. */
const SENT: Readonly<Record<AcmeLanguage, string>> = { en: 'Sent', ar: 'تم الإرسال' };

/** How long the flow waits for the test message to reach the mail drop. */
const DROP_TIMEOUT_MS = 30_000;

/** The session menu's Calendar item, by language. */
const CALENDAR: Readonly<Record<AcmeLanguage, string>> = { en: 'Calendar', ar: 'التقويم' };

/** The start of a scheduled membership's Period words, by language. */
const SCHEDULED_FROM: Readonly<Record<AcmeLanguage, string>> = {
  en: 'Scheduled from',
  ar: 'مجدولة من',
};

/**
 * Waits for the next write of the user's own language and region.
 *
 * @param page - The page.
 * @returns The answer's status.
 */
async function nextLocaleWrite(page: Page): Promise<number> {
  const response = await page.waitForResponse((answer) =>
    new URL(answer.url()).pathname.endsWith('/users/me/locale'),
  );
  return response.status();
}

/**
 * Puts one of the Language & region section's fields back to the tenant's
 * default, its first option.
 *
 * @param page - The page.
 * @param index - The field's combobox, in the section's order.
 */
async function resetLocaleField(page: Page, index: number): Promise<void> {
  await page.goto('/1/me/region');
  const combobox = page.getByRole('main').getByRole('combobox').nth(index);
  await combobox.click();
  const option = page.getByRole('option').first();
  const label = (await option.textContent())?.trim() ?? '';
  const written = nextLocaleWrite(page);
  await option.click();
  await expect(combobox).toHaveText(label);
  expect(await written).toBe(200);
}

test.describe('my settings', () => {
  test('saves a field of the profile', async ({ page, cast, text }) => {
    await openTenant(page, cast.steward);
    await page.goto('/1/me/profile');
    await landed(page);

    // --- Edit: a contact number no earlier run left ---
    await page.locator(DETAILS.edit).click();
    const mobile = `+97150${String(Date.now() % 10_000_000).padStart(7, '0')}`;
    await field(page, 'ContactMobile').locator('input').first().fill(mobile);

    // --- Save: the member's own save, which needs no step-up ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/users/me/save'),
    );
    await page.getByRole('button', { name: text.save, exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    // The number may show in the language's digits.
    await expect
      .poll(async () => latinDigits((await field(page, 'ContactMobile').textContent()) ?? ''))
      .toContain(mobile.slice(-7));
  });

  test('the Notifications section sends a test email, which reaches the mail drop', async ({
    page,
    cast,
    lang,
  }) => {
    await openTenant(page, cast.user);
    await page.goto('/1/me/notifications');
    const row = page.locator('li.tm-notification-settings__test[data-channel="email"]');
    await expect(row).toBeVisible();

    // --- Send a test: the result shows inline beside the button ---
    // The drop stamps the instant it writes; a second's slack covers the clocks' rounding.
    const since = Date.now() - 1_000;
    await row.getByRole('button').click();
    await expect(row.locator('.tm-notification-settings__result--sent')).toHaveText(SENT[lang]);

    // --- The mail drop: one message to the user, dropped since the click ---
    await expect
      .poll(async () => (await droppedTo(cast.user, since)).length, { timeout: DROP_TIMEOUT_MS })
      .toBeGreaterThan(0);
  });

  test("Account opens the identity server's page in a new tab", async ({ page, cast }) => {
    await openTenant(page, cast.user);
    await page.goto('/1/me/profile');
    await landed(page);
    const opened = page.context().waitForEvent('page');
    await page.locator('a.tm-me-hub__link[target="_blank"]').click();
    const account = await opened;
    await account.waitForLoadState();
    expect(new URL(account.url()).pathname).toMatch(/^\/id\//);
    // The app's own tab stays where it was.
    expect(new URL(page.url()).pathname).toBe('/1/me/profile');
    await account.close();
  });

  test.describe("the auditor's own preferences", () => {
    // Each flow changes the auditor's own preferences and puts them back: one at a time.
    test.describe.configure({ mode: 'serial' });

    test('a calendar switched from the session menu while Profile is in edit mode, then a clean Save', async ({
      page,
      cast,
      lang,
      text,
    }) => {
      await openTenant(page, cast.auditor);
      await page.goto('/1/me/profile');
      await landed(page);
      await page.locator(DETAILS.edit).click();
      const mobile = `+97155${String(Date.now() % 10_000_000).padStart(7, '0')}`;
      await field(page, 'ContactMobile').locator('input').first().fill(mobile);

      // --- The session menu's other calendar, written at once while the edit stays ---
      const calendarItem = new RegExp(`^${CALENDAR[lang]}`, 'u');
      const calendars = page.getByRole('menu', { name: CALENDAR[lang], exact: true });
      const menu = await openSessionMenu(page, lang);
      await menu.getByRole('menuitem', { name: calendarItem }).click();
      const before =
        (await calendars.getByRole('menuitemradio', { checked: true }).textContent()) ?? '';
      const written = nextLocaleWrite(page);
      await calendars.getByRole('menuitemradio', { checked: false }).first().click();
      expect(await written).toBe(200);
      await expect(page.locator(DETAILS.save)).toBeVisible();

      // --- Save: the profile's stamp followed the locale's write, so no conflict comes back ---
      const saved = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/users/me/save'),
      );
      await page.getByRole('button', { name: text.save, exact: true }).click();
      expect((await saved).status()).toBe(200);
      await expect(page.locator(DETAILS.edit)).toBeVisible();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);

      // --- The calendar back to the one it was, through the same menu ---
      await (
        await openSessionMenu(page, lang)
      )
        .getByRole('menuitem', { name: calendarItem })
        .click();
      const restored = nextLocaleWrite(page);
      await calendars.getByRole('menuitemradio', { name: before.trim(), exact: true }).click();
      expect(await restored).toBe(200);
    });

    test('a region change re-formats a date the app already shows', async ({
      page,
      cast,
      lang,
    }) => {
      const client = await openTenant(page, cast.auditor);
      // --- A date on a page the auditor reads: the sample New user's scheduled membership ---
      const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
      await page.goto(`/1/users/${String(user)}`);
      await landed(page);
      const scheduled = page
        .locator('tm-user-memberships [role="row"]')
        .filter({ hasText: SCHEDULED_FROM[lang] });
      const before = await scheduled.innerText();

      // --- To Language & region, then a region whose sample date reads otherwise ---
      await page.goto('/1/me/region');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const region = page.getByRole('main').getByRole('combobox').nth(3);
      await region.click();
      const options = page.getByRole('option');
      await expect(options.nth(1)).toBeVisible();
      // Each option is a region's name over a date in its format: the first whose date differs from the default's.
      const texts = await options.allInnerTexts();
      const lines = (option: string): string[] =>
        option
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '');
      const detail = (option: string): string => lines(option).slice(1).join(' ');
      const name = /\((.+)\)/u.exec(texts[0] ?? '')?.[1];
      const mine = texts.find((option, index) => index > 0 && lines(option)[0] === name) ?? '';
      const target = texts.findIndex(
        (option, index) => index > 0 && detail(option) !== '' && detail(option) !== detail(mine),
      );
      expect(target).toBeGreaterThan(0);
      const written = nextLocaleWrite(page);
      await options.nth(target).click();
      expect(await written).toBe(200);

      // --- Back on the user's page, the same date reads in the new region's format ---
      await page.goBack();
      await expect(scheduled).toBeVisible();
      await expect.poll(() => scheduled.innerText()).not.toBe(before);

      // --- The region back to the tenant's default ---
      await resetLocaleField(page, 3);
    });

    test('Display switches the theme and the pinned bar at once', async ({ page, cast }) => {
      await openTenant(page, cast.auditor);
      await page.goto('/1/me/display');
      const themes = page.getByRole('radiogroup').getByRole('radio');
      const html = page.locator('html');

      // --- Dark, then back to the system's: applied in the click's frame, on this device ---
      await themes.nth(2).check();
      await expect(html).toHaveAttribute('data-theme', 'dark');
      await themes.nth(1).check();
      await expect(html).toHaveAttribute('data-theme', 'light');
      await themes.nth(0).check();

      // --- The pinned bar: hidden, then shown again ---
      const toggle = page.getByRole('main').getByRole('switch');
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(pinnedBar(page)).toBeHidden();
      await toggle.click();
      await expect(pinnedBar(page)).toBeVisible();
    });
  });
});
