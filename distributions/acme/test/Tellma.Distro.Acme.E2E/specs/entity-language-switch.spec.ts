// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Route } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, test } from '../support/acme';
import {
  FIRST_CUSTOMER,
  columnHeaders,
  gridRows,
  holdUserWrites,
  readsBeforeBarrier,
  recordEntityReads,
  releaseUserWrites,
  settleSearch,
} from '../support/entity';
import { salesCardSettled } from '../support/details';
import { chooseLanguage, switchLanguage } from '../support/reports';
import { restoreLanguage, sessionButton, SHELL_TEXT, storedLanguage } from '../support/shell';

// A language switch needs no request (spec 0029 §6.2, §18; spec 0030 §5.4):
// the entity model and its labels are on the device, and the grid's plan
// reads every admitted slot of the multilingual names, so the switch
// re-renders the column labels, the names and the details title from the
// held rows, with no read of entity data or metadata. The switch's own
// locale write is held unanswered and aborted at the flow's end, so the
// shared principal's stored language never changes; and the flow then puts
// the stored language back as it found it and reads it back, so a write
// that got past the hold cannot turn the specs after it to the other
// language. The shell's own traffic around a switch is the shell's specs'
// to pin. A page that ends in the middle of its locale write, before the
// write was sent or while it is held, leaves the stored language as the
// flow found it: no write of the departing page reaches the server, the
// one the app sends as the page goes included.

/** The Name column's label in each language. */
const NAME_COLUMN: Readonly<Record<AcmeLanguage, string>> = { en: 'Name', ar: 'الاسم' };

/** Each language by its own name, as the session menu lists it. */
const NATIVE_NAMES: Readonly<Record<AcmeLanguage, string>> = { en: 'English', ar: 'العربية' };

/** The session button's name while the shell does not know the tenant's: the user alone. */
const ACCOUNT_ALONE: Readonly<Record<AcmeLanguage, RegExp>> = {
  en: /^Account: [^,]+$/,
  ar: /^الحساب: [^،]+$/,
};

/** How many times a flow reads the stored language after its page ended, half a second apart. */
const AFTER_READS = 6;

/**
 * Tells the held locale write from the other held user writes.
 *
 * @param route - A held write.
 * @returns True for the locale write.
 */
function isLocaleWrite(route: Route): boolean {
  return new URL(route.request().url()).pathname.endsWith('/users/me/locale');
}

test.describe('entity language switch', () => {
  // The session menu's chunk loads on its first press, and each page's on its first visit, which the
  // worker's install would hold. These flows are not about the worker.
  blockServiceWorker();

  /** The shared principal's stored language as the flow found it; `undefined` until it is read. */
  let language: string | null | undefined;
  /** The user writes the flow's page sent, held unanswered. */
  let held: readonly Route[] = [];

  test.beforeEach(async ({ page, cast }) => {
    // Unread until this flow reads it, so a failed read restores nothing.
    language = undefined;
    await signInAs(page, cast.user);
    language = await storedLanguage(page.context());
    held = await holdUserWrites(page.context());
  });

  // The page closes while the locale write is held, so the write it would
  // flush as it goes never reaches the user's stored language; then the
  // stored language goes back as the flow found it, in case a write got past
  // the hold. A flow that never read the stored language writes none back,
  // and a flow that ended its page itself has released the writes already.
  // The restore runs however the release ends.
  test.afterEach(async ({ page }) => {
    const context = page.context();
    try {
      if (!page.isClosed()) {
        await releaseUserWrites(page);
      }
    } finally {
      if (language !== undefined) {
        await restoreLanguage(context, language);
      }
    }
  });

  test('the customers grid re-renders its labels and names in the other language with no request', async ({
    page,
    lang,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    // Ordered by code, so the order term does not depend on the language.
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Code'));
    const name = columnHeaders(page).and(page.locator('[data-key="Name"]'));
    await expect(name).toContainText(NAME_COLUMN[lang]);
    await expect(gridRows(page).first()).toContainText(FIRST_CUSTOMER[lang].name);

    const reads = recordEntityReads(page);
    await switchLanguage(page, lang, other);
    await expect(name).toContainText(NAME_COLUMN[other]);
    await expect(gridRows(page).first()).toContainText(FIRST_CUSTOMER[other].name);
    expect(await readsBeforeBarrier(page, reads), 'the switch read nothing').toEqual([]);
  });

  // An order by the name is an order by the text the reader sees: its terms name the active
  // slot, so the switch changes the request and reads the page again, once (spec 0029 §6.1, §6.2).
  test('the customers ordered by name are read again, once, in the other language', async ({
    page,
    lang,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Name'));
    const sorted = await gridRows(page).first().innerText();

    const reads = recordEntityReads(page);
    const answered = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/query'),
    );
    await switchLanguage(page, lang, other);
    const response = await answered;
    expect(response.request().postDataJSON(), 'the order names the new slot').toMatchObject({
      orderBy: other === 'en' ? 'Name1' : 'coalesce(Name2, Name1)',
    });
    const answer = (await response.json()) as {
      rows: { columns: { name: string }[]; rows: string[][] };
    };

    // The grid shows the answer's rows, which start with another customer than the first
    // language's order did.
    const slot = other === 'en' ? 'Name1' : 'Name2';
    const first =
      answer.rows.rows[0]![answer.rows.columns.findIndex((column) => column.name === slot)]!;
    expect(sorted).not.toContain(first);
    await expect(gridRows(page).first()).toContainText(first);
    expect(await readsBeforeBarrier(page, reads), 'the switch read the page once').toEqual([
      '/1/api/web/customers/query',
    ]);
  });

  test("a customer's details title re-renders its display name in the other language with no request", async ({
    page,
    lang,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await settleSearch(page, 'customers', () => page.goto('/1/customers?order=Code'));
    // The details page shows the row the grid held at once, then reads the record: the switch
    // waits for that read, so it is not taken for one the switch set off.
    const record = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/customers/get'),
    );
    await gridRows(page).first().locator('a').first().click();
    expect((await record).status()).toBe(200);
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(`C-001 - ${FIRST_CUSTOMER[lang].name}`, { timeout: 15_000 });
    // The page's sales card runs its report once the layout shows, after the record's read: the
    // switch waits for that run to land too, so it is not taken for one the switch set off. The
    // switch itself re-labels the card with no run (spec 0034 §3.5).
    await salesCardSettled(page);

    const reads = recordEntityReads(page);
    await switchLanguage(page, lang, other);
    await expect(title).toHaveText(`C-001 - ${FIRST_CUSTOMER[other].name}`);
    expect(await readsBeforeBarrier(page, reads), 'the switch read nothing').toEqual([]);
  });

  // --- A first visit on a slow server ---
  // The shell shows its menus before the tenant's settings and the user's stored preferences are in, so a language can
  // be picked first. It shows at once and is saved, and the older stored language that then arrives does not undo it.
  test.describe("a language picked before the tenant's settings arrive", () => {
    test.use({ serviceWorkers: 'block' });

    test('shows at once, is saved, and stands once they do', async ({ page, lang }) => {
      const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
      let arrive!: () => void;
      const arrival = new Promise<void>((resolve) => (arrive = resolve));
      await page.route(
        (url) => url.pathname === '/1/api/web/client/sync',
        async (route) => {
          const response = await tmFetchRoute(route);
          const answer = (await response.json()) as {
            me?: { user: { preferredLanguage?: string } };
          };
          if (answer.me) {
            answer.me.user.preferredLanguage = lang;
          }
          await arrival;
          await route.fulfill({ response, json: answer });
        },
      );
      await page.goto('/1');
      // The tenant is not named yet either.
      await page.getByRole('button', { name: ACCOUNT_ALONE[lang] }).click();
      const menu = page.getByRole('menu', { name: SHELL_TEXT[lang].menu });
      await menu
        .getByRole('menuitem', { name: new RegExp(`^${SHELL_TEXT[lang].language}`) })
        .click();
      await page.getByRole('menuitemradio', { name: NATIVE_NAMES[other] }).click();
      const html = page.locator('html');
      await expect(html).toHaveAttribute('lang', other);
      await expect
        .poll(() => held.filter(isLocaleWrite).map((route) => route.request().postDataJSON()), {
          message: 'the locale write, held',
        })
        .toEqual([{ language: other }]);

      // The page's title waits for the settings, so it shows once they have been applied.
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
      arrive();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 });
      await expect(sessionButton(page, other)).toBeVisible();
      await expect(html).toHaveAttribute('lang', other);
    });
  });

  // --- A page that ends in the middle of its locale write ---
  // No service worker controls the page, as none does before the worker takes a new page over, so
  // the locale write is the page's own request and a failure of it is a network failure to the
  // app. The stored language is read for a few seconds after the flow's end, before the hook puts
  // it back: a write of the departing page lands within moments of its departure. A page whose
  // renderer crashed with the write held, as a failed test can leave it, is released all the same:
  // the release neither throws nor leaves a held write paused.
  test.describe('a page that ends in the middle of its locale write', () => {
    test.use({ serviceWorkers: 'block' });

    for (const moment of ['before it was sent', 'while it is held', 'after a crash'] as const) {
      test(`leaves the stored language as the flow found it, ended ${moment}`, async ({
        page,
        lang,
        browserName,
      }) => {
        test.skip(
          moment === 'after a crash' && browserName !== 'chromium',
          'A page crashes its renderer on Chromium only.',
        );
        const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
        await page.goto('/1');
        await expect(sessionButton(page, lang)).toBeVisible({ timeout: 15_000 });
        // The app sends the choice some 600 ms after the click, so the flow can end before it.
        await chooseLanguage(page, lang, other);
        if (moment !== 'before it was sent') {
          await expect
            .poll(() => held.some(isLocaleWrite), { message: 'the locale write, held' })
            .toBe(true);
        }
        if (moment === 'after a crash') {
          const crashed = page.waitForEvent('crash');
          // The navigation never completes: the renderer goes first.
          void page.goto('chrome://crash').catch(() => undefined);
          await crashed;
        }
        await releaseUserWrites(page);
        expect(held, 'the held writes, all aborted').toEqual([]);

        for (let read = 1; read <= AFTER_READS; read++) {
          expect(await storedLanguage(page.context()), `the stored language, read ${read}`).toBe(
            language,
          );
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      });
    }
  });
});
