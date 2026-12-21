// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Locator, type Page } from '@playwright/test';
import { fakeProblem, signInAs, tmIsServerPath, warmUp } from '@tellma/core-testing/e2e';

import {
  ACME_PERF_MULTIPLIER,
  ACME_TEXT,
  type AcmeLanguage,
  blockServiceWorkerOffChromium,
  expect,
  test,
} from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  enterEdit,
  field,
  landed,
  openTenant,
} from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { columnHeader, gridRows } from '../support/search';
import { SHELL_TEXT, openSessionMenu, sessionButton } from '../support/shell';

// The language, formats and errors flows (spec 0024 §13), and the zone
// labels (§7.8). A language switch runs from the session menu and re-renders
// in place; a save the server refuses as forbidden opens one error dialog
// per reason, worded by the reason; Arabic with Latin digits, picked on
// Language & region and never written, writes a number in Latin digits and
// starts its date picker's weeks on Sunday; and with the device in London
// against a Riyadh display zone, an instant carries the zone's offset where
// the table says, and a date never does. A Language & region change
// re-rendering every tab with one request writes the user's own preference,
// so it is my-settings.spec.ts's, among the auditor's flows that change and
// put back its own preferences one at a time.

/** The language submenu's rows: each language by its native name. */
const NATIVE_NAMES: Readonly<Record<AcmeLanguage, string>> = { en: 'English', ar: 'العربية' };

/** The longest a language switch may take, from the click to the page in the new language, in milliseconds. */
const SWITCH_MS = 100;

/** A `forbidden` refusal's reason, with the arguments the server's refusal carries and what its dialog says. */
interface ForbiddenCase {
  /** The reason, as the wire spells it. */
  readonly reason: 'no-grant' | 'outside-filter' | 'restricted-path';
  /** The refusal's arguments beside the reason. */
  readonly args: Readonly<Record<string, string>>;
  /** The dialog's title, by language, as the app's string packs word it for these arguments. */
  readonly title: Readonly<Record<AcmeLanguage, string>>;
  /** The permission the dialog's message names, by language, as the Access tab names it. */
  readonly names: Readonly<Record<AcmeLanguage, string>>;
}

/** The customer's Save permission, as the Access tab names it in each language. */
const CUSTOMERS_SAVE: Readonly<Record<AcmeLanguage, string>> = {
  en: 'Customers: Create and edit',
  ar: 'العملاء: إنشاء وتعديل',
};

/** One refusal per reason: a save without the permission, outside its filter, and through a path the user may not read. */
const FORBIDDEN: readonly ForbiddenCase[] = [
  {
    reason: 'no-grant',
    args: { resource: 'acme.Customer', action: 'Save' },
    title: { en: "You don't have permission for this", ar: 'ليست لديك صلاحية لذلك' },
    names: CUSTOMERS_SAVE,
  },
  {
    reason: 'outside-filter',
    args: { resource: 'acme.Customer', action: 'Save' },
    title: { en: "Your access doesn't cover this record", ar: 'صلاحياتك لا تشمل هذا السجل' },
    names: CUSTOMERS_SAVE,
  },
  {
    reason: 'restricted-path',
    args: { resource: 'acme.Customer', action: 'Read', path: 'CreditLimit' },
    title: { en: "You can't see Credit limit here", ar: 'لا يمكنك رؤية حد الائتمان هنا' },
    names: { en: 'Customers', ar: 'العملاء' },
  },
];

/** The amount the regional-formats flow shows, as decimal text, and as Latin digits write it at its scale's first two places. */
const AMOUNT = { wire: '1234567.8900', shown: '1,234,567.89' } as const;

/** The Arabic language's name on Language & region, and the Digits field's name once the page is in Arabic. */
const ARABIC = { language: 'العربية', digits: 'الأرقام' } as const;

/** The display zone the zone-label flow gives the user, and the device's zone, three hours behind it all year. */
const ZONES = { display: 'Asia/Riyadh', device: 'Europe/London' } as const;

/** A GMT offset label of three hours ahead, in Latin or Arabic-Indic digits, as either language writes it. */
const PLUS_THREE = /(?:GMT|غرينتش)\+(?:3|٣)(?![0-9٠-٩:])/u;

/** Any GMT offset label, as either language writes it. */
const ANY_OFFSET = /GMT|غرينتش/u;

/**
 * Answers an API route of every tab of a context with the server's own
 * answer, its JSON body changed first.
 *
 * @typeParam T - The body's shape, the members the patch reads.
 * @param context - The context.
 * @param path - The route's path, such as `/1/api/web/customers/get`.
 * @param patch - Changes the parsed body in place.
 */
async function patchJson<T>(
  context: BrowserContext,
  path: string,
  patch: (body: T) => void,
): Promise<void> {
  await context.route(
    (url) => url.pathname === path,
    async (route) => {
      try {
        const response = await route.fetch();
        const body = (await response.json()) as T;
        patch(body);
        await route.fulfill({ response, json: body });
      } catch (error) {
        // A request the page cancels, as a navigation does to a read still under way, disposes
        // its fetched response before its body is read. Nothing waits for that answer any more.
        if (!(error instanceof Error && error.message.includes('Response has been disposed'))) {
          throw error;
        }
      }
    },
  );
}

/**
 * Navigates within the app, as a link would: the router takes the new path
 * from a history entry, so the document and what it holds in memory stay.
 *
 * @param page - The page, on the app.
 * @param url - The path to go to.
 */
async function navigateInApp(page: Page, url: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, url);
}

/**
 * Picks an option of a combobox of Language & region.
 *
 * @param page - The page, on Language & region.
 * @param combobox - The field's combobox.
 * @param option - Text the option holds.
 */
async function pickOption(page: Page, combobox: Locator, option: string | RegExp): Promise<void> {
  await combobox.click();
  await page.getByRole('option').filter({ hasText: option }).first().click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/** What the page probe records of a language switch. */
interface SwitchProbe {
  /** Milliseconds from the click to the first frame in the new language; unset before it. */
  __acmeSwitchMs?: number;
  /** The server requests the page made from the click to that frame. */
  __acmeSwitchRequests?: string[];
}

/**
 * Opens the live tenant's home warm, as the user, with the user's locale
 * writes aborted: a switch changes the device alone, never the account the
 * flows of the run share.
 *
 * @param page - The page.
 * @param email - The user.
 * @param lang - The project's language.
 */
async function openHome(page: Page, email: string, lang: AcmeLanguage): Promise<void> {
  await page.context().route(
    (url) => url.pathname.endsWith('/users/me/locale'),
    (route) => route.abort(),
  );
  await signInAs(page, email);
  await warmUp(page, '/1');
  await page.goto('/1');
  await expect(sessionButton(page, lang)).toBeVisible();
  await page.waitForLoadState('networkidle');
}

/**
 * Switches the page to another language from the session menu.
 *
 * @param page - The page, on a tenant page.
 * @param lang - The language it shows.
 * @param other - The language to switch to.
 * @param probe - Whether to time the click's switch with the page probe, before the click.
 */
async function switchLanguage(
  page: Page,
  lang: AcmeLanguage,
  other: AcmeLanguage,
  probe = false,
): Promise<void> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[lang].language}`) }).click();
  const row = page.getByRole('menuitemradio', { name: NATIVE_NAMES[other] });
  await expect(row).toBeVisible();
  if (probe) {
    // The probe starts at the click, and checks each frame for the new
    // language on the document and in the home's heading; the server
    // requests the page makes meanwhile are counted.
    const home = ACME_TEXT[other].home;
    await page.evaluate(
      ({ other, source, flags }) => {
        const probe = window as SwitchProbe;
        const requests: string[] = [];
        probe.__acmeSwitchRequests = requests;
        const fetch = window.fetch.bind(window);
        window.fetch = (input, init) => {
          if (probe.__acmeSwitchMs === undefined) {
            requests.push(
              new URL(input instanceof Request ? input.url : String(input), location.href).pathname,
            );
          }
          return fetch(input, init);
        };
        const heading = typeof source === 'string' ? new RegExp(source, flags) : null;
        document.addEventListener(
          'click',
          () => {
            const start = performance.now();
            const check = (): void => {
              const text = document.querySelector('h1')?.textContent?.trim() ?? '';
              if (
                document.documentElement.lang === other &&
                (heading === null || heading.test(text))
              ) {
                probe.__acmeSwitchMs = performance.now() - start;
              } else {
                requestAnimationFrame(check);
              }
            };
            requestAnimationFrame(check);
          },
          { capture: true, once: true },
        );
      },
      {
        other,
        source: typeof home === 'string' ? null : home.source,
        flags: typeof home === 'string' ? '' : home.flags,
      },
    );
  }
  await row.click();
}

test.describe('language, formats and errors', () => {
  test('a language switch re-renders in place', async ({ page, lang, cast }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await openHome(page, cast.user, lang);
    // A mark on the document: a reload or a new document would lose it.
    await page.evaluate(() => ((window as { __acmeKept?: boolean }).__acmeKept = true));

    await switchLanguage(page, lang, other);

    await expect(page.locator('html')).toHaveAttribute('lang', other);
    await expect(page.locator('html')).toHaveAttribute('dir', other === 'ar' ? 'rtl' : 'ltr');
    await expect(
      page.getByRole('heading', { level: 1, name: ACME_TEXT[other].home }),
    ).toBeVisible();
    await expect(sessionButton(page, other)).toBeVisible();
    await expect(page).toHaveURL('/1');
    expect(await page.evaluate(() => (window as { __acmeKept?: boolean }).__acmeKept)).toBe(true);
  });

  test('language-switch: no request, and under 100 ms @perf', async ({ page, lang, cast }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await openHome(page, cast.user, lang);
    // The other language's strings are on the device once it has shown once, as on a warm launch.
    await switchLanguage(page, lang, other);
    await expect(page.locator('html')).toHaveAttribute('lang', other);
    await switchLanguage(page, other, lang);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await page.waitForLoadState('networkidle');

    await switchLanguage(page, lang, other, true);

    await expect
      .poll(() => page.evaluate(() => (window as SwitchProbe).__acmeSwitchMs))
      .toBeDefined();
    const { ms, requests } = await page.evaluate(() => ({
      ms: (window as SwitchProbe).__acmeSwitchMs!,
      requests: (window as SwitchProbe).__acmeSwitchRequests ?? [],
    }));
    test.info().annotations.push({ type: 'language switch', description: `${Math.round(ms)} ms` });
    expect(requests.filter(tmIsServerPath)).toEqual([]);
    expect(ms).toBeLessThanOrEqual(SWITCH_MS * ACME_PERF_MULTIPLIER);
  });

  test('an error dialog for each forbidden reason', async ({ page, lang, text, cast }) => {
    // The save is answered by the test, so nothing is written: the geometry flow's customer, which no flow saves.
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);
    await page.goto(`/1/customers/${id}`);
    await landed(page);
    await enterEdit(page);
    // A save with no change only leaves edit mode: an edit the server never sees gives it something to send.
    await field(page, 'Code').locator('input').fill(`${DETAILS_CUSTOMERS[lang].geometry}-F`);

    for (const refusal of FORBIDDEN) {
      // --- Save, refused for the reason: the dialog names what the reason does ---
      const stop = await fakeProblem(page, 'web/customers/save', {
        status: 403,
        code: 'forbidden',
        extensions: { arguments: { ...refusal.args, reason: refusal.reason } },
      });
      await page.locator(DETAILS.save).click();
      const dialog = page.getByRole('alertdialog', { name: refusal.title[lang], exact: true });
      await expect(dialog, refusal.reason).toBeVisible();
      await expect(dialog.locator('.tm-error-dialog__message'), refusal.reason).toContainText(
        refusal.names[lang],
      );
      await stop();

      // --- Escape closes it, and the edit stays ---
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator(DETAILS.save)).toBeVisible();
    }
    // --- The edit is discarded, so no draft of it stays ---
    await page.locator(DETAILS.cancel).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
  });

  test('regional-formats: Acme in ar with Latin digits shows 1,234,567.89 and a Sunday-first date picker', async ({
    page,
    cast,
    lang,
  }) => {
    // The picks change this device alone: the locale writes are held, and the flow stays on one document.
    await holdUserWrites(page.context());
    // The administrator may open a new invoice in both projects.
    const client = await openTenant(page, cast.admin);
    const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);
    // The customer's credit limit reads as an amount whose digits and grouping both show.
    await patchJson<{ entities?: Record<string, unknown>[] }>(
      page.context(),
      '/1/api/web/customers/get',
      (body) => {
        for (const entity of body.entities ?? []) {
          entity['creditLimit'] = AMOUNT.wire;
        }
      },
    );

    // --- Language & region: Arabic, then its Latin digits ---
    await page.goto('/1/me/region');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await pickOption(page, page.getByRole('main').getByRole('combobox').first(), ARABIC.language);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    const digits = page.getByRole('main').getByRole('combobox', { name: ARABIC.digits });
    // Latin is the option whose sample, 123, is written in Latin digits.
    await pickOption(page, digits, /123/u);
    await expect(digits).toContainText('123');

    // --- A customer's credit limit, in Latin digits and grouping ---
    await navigateInApp(page, `/1/customers/${id}`);
    await landed(page);
    const limit = field(page, 'CreditLimit');
    await expect(limit).toContainText(AMOUNT.shown);
    await expect(limit).not.toContainText(/[٠-٩]/u);

    // --- A new invoice's posting date: its picker's weeks start on Sunday ---
    await navigateInApp(page, '/1/sales-invoices/new');
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await field(page, 'PostingDate').locator('.tm-date-picker__toggle').click();
    const headers = page.getByRole('dialog').getByRole('columnheader');
    await expect(headers).toHaveCount(7);
    // Sunday's and Saturday's names as this browser writes them, short or narrow: the picker takes
    // the narrow names where the short ones are the long ones, as in Arabic.
    const names = await page.evaluate(() => {
      const day = (date: number, weekday: 'short' | 'narrow'): string =>
        new Intl.DateTimeFormat('ar', { weekday, timeZone: 'UTC' }).format(
          new Date(Date.UTC(2024, 0, date, 12)),
        );
      // 7 and 13 January 2024 are a Sunday and a Saturday.
      return {
        sunday: [day(7, 'short'), day(7, 'narrow')],
        saturday: [day(13, 'short'), day(13, 'narrow')],
      };
    });
    expect(names.sunday).toContain((await headers.first().textContent())?.trim());
    expect(names.saturday).toContain((await headers.last().textContent())?.trim());
    await page.keyboard.press('Escape');

    await releaseUserWrites(page);
  });
});

test.describe('time zones', () => {
  // The device-zone prompt's flows are in device-zone.spec.ts.
  // Chromium warms the app up and keeps the worker; Firefox and WebKit boot it cold without one.
  blockServiceWorkerOffChromium();
  // The device three hours behind the display zone, all year: neither keeps summer time now.
  test.use({ timezoneId: ZONES.device });

  test('zone-labels: labels present or absent with the device in London against a Riyadh preference @cross-engine', async ({
    page,
    cast,
    lang,
    browserName,
  }) => {
    // A cold boot without the worker, and a grid's first paint, take longer off Chromium.
    test.slow(browserName !== 'chromium');
    // The user prefers Riyadh's time on this device's reads: the sync's envelope says so, and
    // nothing is written to the account the flows of the run share.
    await patchJson<{ me?: { user?: Record<string, unknown> } }>(
      page.context(),
      '/1/api/web/client/sync',
      (body) => {
        if (body.me?.user !== undefined) {
          body.me.user['preferredTimeZone'] = ZONES.display;
        }
      },
    );
    const client = await openTenant(page, cast.user);
    const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);

    // --- A details field of an instant: the value carries the display zone's offset ---
    await page.goto(`/1/customers/${id}`);
    await landed(page);
    await page.locator('main tm-details-audit [aria-expanded="false"]').click();
    const created = field(page, 'CreatedAt');
    await expect(created).toContainText(PLUS_THREE);

    // --- A grid column of instants: the header carries the label once, and the cells none ---
    await page.goto('/1/customers?view=grid&cols=Code,CreatedAt');
    const instants = columnHeader(page, 'CreatedAt');
    await expect(instants).toContainText(PLUS_THREE);
    expect(((await instants.innerText()).match(new RegExp(ANY_OFFSET, 'gu')) ?? []).length).toBe(1);
    await expect(gridRows(page).first()).toBeVisible();
    const column = await instants.getAttribute('data-col');
    const cells = gridRows(page).locator(`[role="gridcell"][data-col="${column}"]`);
    await expect(cells.first()).toContainText(/[0-9٠-٩]/u);
    for (const text of await cells.allInnerTexts()) {
      expect(text).not.toMatch(ANY_OFFSET);
    }

    // --- A date column: neither its header nor its cells carry a label ---
    await page.goto('/1/sales-invoices?view=grid&cols=SerialNumber,PostingDate');
    const dates = columnHeader(page, 'PostingDate');
    await expect(dates).toBeVisible();
    await expect(gridRows(page).first()).toBeVisible();
    await expect(dates).not.toContainText(ANY_OFFSET);
    const dateColumn = await dates.getAttribute('data-col');
    const dateCells = gridRows(page).locator(`[role="gridcell"][data-col="${dateColumn}"]`);
    await expect(dateCells.first()).toContainText(/[0-9٠-٩]/u);
    for (const text of await dateCells.allInnerTexts()) {
      expect(text).not.toMatch(ANY_OFFSET);
    }
  });
});
