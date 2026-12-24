// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import { openTabs, tmIsServerPath } from '@tellma/core-testing/e2e';

import { droppedTo } from '../support/admin';
import {
  ACME_TENANTS,
  type AcmeLanguage,
  blockServiceWorkerOffChromium,
  expect,
  test,
} from '../support/acme';
import { DETAILS, field, firstRow, landed, latinDigits, openTenant } from '../support/details';
import { openedBy } from '../support/new-tab';
import { openSessionMenu, pinnedBar } from '../support/shell';
import { recordPaths, refresherSettled } from '../support/tabs';

// My settings against the real server (spec 0032 §8, §14): the steward
// saves a field of its own profile, whose save sends the members a member
// may change; the user's Notifications section sends a test message by
// email, which reaches the e2e host's mail drop addressed to the user (spec
// 0028 §10.3); and Account opens the identity server's page in a new tab.
// The auditor, whose user record no other flow edits, then runs the flows
// that change its own preferences, one at a time and each put back: a
// calendar switched from the session menu while Profile is in edit mode,
// whose Save then lands with no conflict; a region change re-formatting a
// date the app already shows; a region change in one tab re-formatting that
// date in every other tab with no request but its own write; and the theme
// and the pinned bar from Display.
// The profile flow edits the steward's contact number, which no other flow
// reads. Both profile saves run in tenant 2: a profile save whose permission
// set moves between its check and its write is refused as stale, and the
// stewards' user and role saves move tenant 1's set, while no flow on PR
// moves tenant 2's. Both projects run every flow, each with principals whose
// accounts read its language; Firefox and WebKit run the profile save, the
// region change and Display, in English.

/** The tenant of the profile saves, where no flow on PR moves the permission set. */
const PROFILE_TENANT = ACME_TENANTS.sandbox;

/** How long a flow waits for a write it caused to come back. */
const WRITE_TIMEOUT_MS = 30_000;

/** The Notifications section's test result once the message is handed over, by language. */
const SENT: Readonly<Record<AcmeLanguage, string>> = { en: 'Sent', ar: 'تم الإرسال' };

/** The Notifications section's test result once the provider refused the user's address, by language and form of address. */
const REFUSED: Readonly<Record<AcmeLanguage, RegExp>> = {
  en: /^Your email address was refused\. Check it in your profile, or ask your administrator for help\.$/,
  ar: /^رُفض عنوان بريدك الإلكتروني\. تحققي? منه في ملفك الشخصي، أو اطلبي? المساعدة من المسؤول\.$/,
};

/** How long the flow waits for the test message to reach the mail drop. */
const DROP_TIMEOUT_MS = 30_000;

/** The session menu's Calendar item, by language. */
const CALENDAR: Readonly<Record<AcmeLanguage, string>> = { en: 'Calendar', ar: 'التقويم' };

/** The start of a scheduled membership's Period words, by language. */
const SCHEDULED_FROM: Readonly<Record<AcmeLanguage, string>> = {
  en: 'Scheduled from',
  ar: 'مجدولة من',
};

/** The path of the client's telemetry batches. */
const TELEMETRY = '/api/client-telemetry';

/** The path of the user's own preference writes. */
const PREFERENCES_WRITE = '/1/api/web/users/me/preferences/set';

/**
 * Records, from now on, the context's tabs' preference writes that set the
 * recently visited pages alone: a tab counts a page it shows for 2 s as a
 * visit and writes the list behind, whatever else the tab does meanwhile.
 *
 * @param context - The context.
 * @returns The writes' bodies, as they are sent.
 */
function recordVisitWrites(context: BrowserContext): string[] {
  const writes: string[] = [];
  // The recents' write-behind key, spec 0025 §13: a write that sets nothing else.
  context.on('request', (request) => {
    const body = request.postData();
    if (
      request.serviceWorker() === null &&
      new URL(request.url()).pathname === PREFERENCES_WRITE &&
      body !== null
    ) {
      const { items = [] } = JSON.parse(body) as { items?: { key?: string }[] };
      if (items.length > 0 && items.every((item) => item.key === 'nav.recent')) {
        writes.push(body);
      }
    }
  });
  return writes;
}

/**
 * Waits for the next write of the user's own language and region, failing
 * with the step's name when none comes back in time.
 *
 * @param page - The page.
 * @param step - The step that causes the write, named in the failure.
 * @returns The answer's status.
 */
async function nextLocaleWrite(page: Page, step: string): Promise<number> {
  const response = await page
    .waitForResponse((answer) => new URL(answer.url()).pathname.endsWith('/users/me/locale'), {
      timeout: WRITE_TIMEOUT_MS,
    })
    .catch((error: unknown) => {
      const message = `No users/me/locale write came back within ${WRITE_TIMEOUT_MS} ms of ${step}.`;
      throw new Error(message, { cause: error });
    });
  return response.status();
}

/** The pinned bar's preference key, which its writes name. */
const PINNED_BAR_KEY = 'nav.pinnedBarVisible';

/**
 * Waits for the accepted write of the pinned bar's preference that shows or
 * hides it, failing with the step's name when none comes back in time. A
 * hide writes false; a show writes true, or drops the key back to its
 * default, so its body never carries false.
 *
 * @param page - The page.
 * @param visible - Whether the write shows the bar.
 * @param step - The step that causes the write, named in the failure.
 */
async function pinnedBarWritten(page: Page, visible: boolean, step: string): Promise<void> {
  await page
    .waitForResponse(
      (answer) => {
        const body = answer.request().postData() ?? '';
        return (
          answer.url().includes('/users/me/preferences/') &&
          answer.ok() &&
          body.includes(PINNED_BAR_KEY) &&
          body.includes('false') !== visible
        );
      },
      { timeout: WRITE_TIMEOUT_MS },
    )
    .catch((error: unknown) => {
      const message = `No pinned bar preference write came back within ${WRITE_TIMEOUT_MS} ms of ${step}.`;
      throw new Error(message, { cause: error });
    });
}

/**
 * Waits for the user's own profile save to come back, failing with the
 * step's name when it does not in time.
 *
 * @param page - The page.
 * @param step - The step that saves, named in the failure.
 * @returns The answer's status.
 */
async function nextProfileSave(page: Page, step: string): Promise<number> {
  const response = await page
    .waitForResponse((answer) => new URL(answer.url()).pathname.endsWith('/users/me/save'), {
      timeout: WRITE_TIMEOUT_MS,
    })
    .catch((error: unknown) => {
      throw new Error(`No users/me/save came back within ${WRITE_TIMEOUT_MS} ms of ${step}.`, {
        cause: error,
      });
    });
  return response.status();
}

/** The region a flow picks: its option's place in the field's list, and its name. */
interface PickedRegion {
  /** The option's index. */
  readonly index: number;
  /** The region's name, the option's first line. */
  readonly name: string;
}

/**
 * Opens the Region field of Language & region, and finds the first region
 * whose sample date reads otherwise than the region shown, so a date the
 * app shows reads otherwise once it is picked. Each option is a region's
 * name over its sample, a number and a fixed date in its format; a region
 * whose number alone differs would leave a date as it was.
 *
 * @param page - The page, on Language & region.
 * @returns The field's options, open, and the region to pick.
 */
async function regionWhoseDateDiffers(
  page: Page,
): Promise<{ readonly options: Locator; readonly region: PickedRegion }> {
  const field = page.getByRole('main').getByRole('combobox').nth(3);
  await field.click();
  const options = page.getByRole('option');
  await expect(options.nth(1)).toBeVisible();
  const texts = await options.allInnerTexts();
  const lines = (option: string): string[] =>
    option
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '');
  const sampleDate = (option: string): string =>
    lines(option).slice(1).join(' ').split(' · ')[1] ?? '';
  // The region shown: the selected option, unless that is the first, the default, which names the
  // region it stands for, whose own option has its date. An earlier run that failed before its reset
  // may have left another region picked: the date shown is then that region's.
  const selected = await options.evaluateAll((all) =>
    all.findIndex((option) => option.getAttribute('aria-selected') === 'true'),
  );
  const name = /\((.+)\)/u.exec(texts[0] ?? '')?.[1];
  const mine =
    selected > 0
      ? (texts[selected] ?? '')
      : (texts.find((option, index) => index > 0 && lines(option)[0] === name) ?? '');
  const index = texts.findIndex(
    (option, at) => at > 0 && sampleDate(option) !== '' && sampleDate(option) !== sampleDate(mine),
  );
  expect(index).toBeGreaterThan(0);
  return { options, region: { index, name: lines(texts[index] ?? '')[0] ?? '' } };
}

/**
 * Puts one of tenant 1's Language & region fields back to the tenant's
 * default, its first option. The field shows the cached profile until the
 * fresh one lands, so the pick waits until it shows the value the flow wrote:
 * a pick equal to the value shown is no change, and sends nothing.
 *
 * @param page - The page.
 * @param index - The field's combobox, in the section's order.
 * @param current - Text the field shows for the value the flow wrote.
 */
async function resetLocaleField(page: Page, index: number, current: string): Promise<void> {
  await page.goto('/1/me/region');
  const combobox = page.getByRole('main').getByRole('combobox').nth(index);
  await expect(combobox).toContainText(current);
  await combobox.click();
  const option = page.getByRole('option').first();
  const label = (await option.textContent())?.trim() ?? '';
  // --- A field already at the default has nothing to write ---
  if ((await combobox.textContent())?.trim() === label) {
    await page.keyboard.press('Escape');
    return;
  }
  const written = nextLocaleWrite(page, 'the reset to the default');
  await option.click();
  await expect(combobox).toHaveText(label);
  expect(await written).toBe(200);
}

test.describe('my settings', () => {
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();

  test('saves a field of the profile @cross-engine', async ({ page, cast, text }) => {
    await openTenant(page, cast.steward);
    await page.goto(`/${PROFILE_TENANT}/me/profile`);
    await landed(page);

    // --- Edit: a contact number no earlier run left ---
    await page.locator(DETAILS.edit).click();
    const mobile = `+97150${String(Date.now() % 10_000_000).padStart(7, '0')}`;
    await field(page, 'ContactMobile').locator('input').first().fill(mobile);

    // --- Save: the member's own save, which needs no step-up ---
    const saved = nextProfileSave(page, "the steward's Save");
    await page.getByRole('button', { name: text.save, exact: true }).click();
    expect(await saved).toBe(200);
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

  test('a test email the provider refused says so inline and links to the profile that corrects the address', async ({
    page,
    cast,
    lang,
  }) => {
    // --- The provider's refusal, which the mail drop never gives: the server's answer for it. On the
    // context, whose routes also see what the service worker sends for the page ---
    await page
      .context()
      .route('**/users/me/test-notification', (route) => route.fulfill({ json: 'Rejected' }));
    await openTenant(page, cast.user);
    await page.goto('/1/me/notifications');
    const row = page.locator('li.tm-notification-settings__test[data-channel="email"]');
    await row.getByRole('button').click();
    const result = row.locator('.tm-notification-settings__result');
    await expect(result).toHaveText(REFUSED[lang]);

    // --- The text itself is the way to the correction ---
    await result.getByRole('link').click();
    await expect(page).toHaveURL(/\/1\/me\/profile$/);
  });

  test("Account opens the identity server's page in a new tab", async ({ page, cast }) => {
    await openTenant(page, cast.user);
    await page.goto('/1/me/profile');
    await landed(page);
    const account = await openedBy(page, () =>
      page.locator('a.tm-section-nav__link[target="_blank"]').click(),
    );
    await expect.poll(() => account.shows('h1')).toBe(true);
    expect(new URL(await account.url()).pathname).toMatch(/^\/id\//);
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
      await page.goto(`/${PROFILE_TENANT}/me/profile`);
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
      const written = nextLocaleWrite(page, "the session menu's calendar switch");
      await calendars.getByRole('menuitemradio', { checked: false }).first().click();
      expect(await written).toBe(200);
      await expect(page.locator(DETAILS.save)).toBeVisible();

      // --- Save: the profile's stamp followed the locale's write, so no conflict comes back ---
      const saved = nextProfileSave(page, "the auditor's Save after the calendar switch");
      await page.getByRole('button', { name: text.save, exact: true }).click();
      expect(await saved).toBe(200);
      await expect(page.locator(DETAILS.edit)).toBeVisible();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);

      // --- The calendar back to the one it was, through the same menu ---
      await (
        await openSessionMenu(page, lang)
      )
        .getByRole('menuitem', { name: calendarItem })
        .click();
      const restored = nextLocaleWrite(page, "the session menu's calendar restore");
      await calendars.getByRole('menuitemradio', { name: before.trim(), exact: true }).click();
      expect(await restored).toBe(200);
    });

    test('a region change re-formats a date the app already shows @cross-engine', async ({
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
      const { options, region } = await regionWhoseDateDiffers(page);
      const written = nextLocaleWrite(page, 'the region pick');
      await options.nth(region.index).click();
      expect(await written).toBe(200);

      // --- Back on the user's page, the same date reads in the new region's format ---
      await page.goBack();
      await expect(scheduled).toBeVisible();
      await expect.poll(() => scheduled.innerText()).not.toBe(before);

      // --- The region back to the tenant's default ---
      await resetLocaleField(page, 3, region.name);
    });

    test('regional-formats: a Language & region change re-renders every tab with one request', async ({
      page,
      cast,
      lang,
    }) => {
      const client = await openTenant(page, cast.auditor);
      const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
      // --- This tab on Language & region first, so it stays the leader that hears the write's hub event ---
      // The leader waits for its own write's result and adopts it, so the event costs no sync. A write
      // from a tab that is not the leader races the leader's refresh for the sync lock, and may cost one.
      const visits = recordVisitWrites(page.context());
      await page.goto('/1/me/region');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // The page counts as a visit once it has shown for 2 s, and its write goes 2 s after that: it goes
      // before the pick, so its hub event and adoption never interleave with the locale write's.
      await expect
        .poll(() => visits.some((body) => body.includes('me/region')), {
          timeout: WRITE_TIMEOUT_MS,
        })
        .toBe(true);

      // --- Two more tabs on a page with a date: the sample New user's scheduled membership ---
      const others = await openTabs(page.context(), 2, `/1/users/${String(user)}`);
      const dates = others.map((tab) =>
        tab.locator('tm-user-memberships [role="row"]').filter({ hasText: SCHEDULED_FROM[lang] }),
      );
      const before: string[] = [];
      for (const date of dates) {
        await expect(date).toBeVisible();
        before.push(await date.innerText());
      }

      // --- This tab: a region whose sample date reads otherwise ---
      const { options, region } = await regionWhoseDateDiffers(page);
      // Every request any tab sends from the pick on, the worker's own fetches aside.
      const sent = recordPaths(page.context());
      const visitsBefore = visits.length;
      const written = nextLocaleWrite(page, 'the region pick');
      await options.nth(region.index).click();
      expect(await written).toBe(200);

      // --- Every other tab re-formats the date in place, and the write was the only request ---
      for (const [index, date] of dates.entries()) {
        await expect
          .poll(() => date.innerText(), `tab ${String(index + 2)}`)
          .not.toBe(before[index]);
      }
      // A sync the leader's refresher would send waits out its throttle first, so the count waits too.
      // Another visit's write, of a tab shown again, is the recents' own, whatever the pick does, and
      // a telemetry batch, which a tab sends as it hides, carries no data: the count sets both aside.
      await refresherSettled(page, 1, sent);
      expect(
        sent
          .filter(tmIsServerPath)
          .filter((path) => path !== PREFERENCES_WRITE && path !== TELEMETRY),
      ).toEqual(['/1/api/web/users/me/locale']);
      expect(
        sent.filter((path) => path === PREFERENCES_WRITE).length,
        'preference writes other than visits',
      ).toBe(visits.length - visitsBefore);
      for (const tab of others) {
        await tab.close();
      }

      // --- The region back to the tenant's default ---
      await resetLocaleField(page, 3, region.name);
    });

    test('Display switches the theme and the pinned bar at once @cross-engine', async ({
      page,
      cast,
    }) => {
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

      // --- The pinned bar: hidden, then shown again, each write awaited so the next run starts shown ---
      // The tenant keeps the preference between runs: a run stopped between the two writes left it hidden.
      const toggle = page.getByRole('main').getByRole('switch');
      if (!(await toggle.isChecked())) {
        const restored = pinnedBarWritten(page, true, 'showing the bar a stopped run left hidden');
        await toggle.click();
        await restored;
      }
      await expect(toggle).toBeChecked();
      const hidden = pinnedBarWritten(page, false, 'hiding the bar');
      await toggle.click();
      await expect(pinnedBar(page)).toBeHidden();
      await hidden;
      const shown = pinnedBarWritten(page, true, 'showing the bar');
      await toggle.click();
      await expect(pinnedBar(page)).toBeVisible();
      await shown;
    });
  });
});
