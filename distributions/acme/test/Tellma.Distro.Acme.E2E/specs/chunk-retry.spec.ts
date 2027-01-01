// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, tmFetchRoute } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { attentionButton, attentionPanel } from '../support/attention';
import { DETAILS, enterEdit, field, firstRow, landed } from '../support/details';
import { holdUserWrites, openReadingClient, releaseUserWrites } from '../support/entity';
import { chooseLanguage } from '../support/reports';
import { settleRead } from '../support/search';
import { restoreLanguage, storedLanguage } from '../support/shell';

// A page chunk that fails to load (spec 0024 §4.4, §11): with no newer
// version, the page shows the offline view, and its Try again loads the
// page. Chromium today keeps a module that failed to load as failed until
// its document goes, so a retry that imported it again in place would fail
// at once; Try again loads the document again instead. The search page
// does the same for a part of its own a press loads, such as the Filters
// panels, in its rows' place, and keeps the view while the browser is
// offline. A page's action bar whose deferred buttons fail to load keeps
// its primary actions usable as plain buttons, with one More trigger that
// says why it is disabled. Over an edit with unsaved changes, Try again in
// the entity picker's page keeps the document and says why, so the edit is
// never lost to the reload. Each flow has spent the tab's one recovery
// reload first, so the failure shows its view: the reload itself has a flow
// of its own (recovery-reload.spec.ts). The bell, whose panel has no place on
// the page until it opens, says it in a toast with Try again; the report
// studio's Definition panel says it in the panel's own place. Cancel's
// question over an edit says it in a toast too, and asks once its code can
// be had, in the same document, so the edit is never stuck. A language
// picked over an edit whose files do not load leaves the app whole in its
// language, and a toast names the language, with a Try again that switches
// to it once the edit is done.

/** The window with the mark the test sets before Try again. */
interface AcmeRetryWindow {
  /** Set on the document that showed the error; a document loaded since has none. */
  __acmeBeforeRetry?: boolean;
}

/** The JavaScript chunks the build emits, which the route aborts. */
const CHUNK = /\/chunk-[^/]+\.js$/;

/** Writes the mark of a recovery reload that has just run, in the page. */
const markSpent = (): void =>
  sessionStorage.setItem(
    'tm.recovery',
    JSON.stringify({ at: Date.now(), kind: 'route', sent: true }),
  );

/**
 * Spends the tab's one recovery reload, as a reload a moment ago would
 * have, so a chunk that fails now shows its view. The mark lasts half a
 * minute, so spend it just before what fails.
 *
 * @param page - The page, on the app.
 */
async function spendRecovery(page: Page): Promise<void> {
  await page.evaluate(markSpent);
}

/**
 * Spends the recovery reload of every document the page opens from now on,
 * as it starts, for a chunk the page itself asks for: however long the page
 * took to come, the mark is no older than its document.
 *
 * @param page - The page.
 */
async function spendRecoveryOnLoad(page: Page): Promise<void> {
  await page.addInitScript(markSpent);
}

/** How the refusal to reload over unsaved work begins, in each language. */
const BLOCKED: Readonly<Record<AcmeLanguage, string>> = {
  en: 'This needs a reload, which could lose unsaved work.',
  ar: 'يتطلب ذلك إعادة التحميل، وقد يضيع بها عمل غير محفوظ.',
};

/** The compiled definition of the action bar's deferred view, which marks the chunk that holds it. */
const BAR_VIEW = 'selectors:[["tm-page-action-bar-view"]]';

/** The compiled definition of the bell's panel, which marks the chunk that holds it. */
const BELL_PANEL = 'selectors:[["tm-bell-panel"]]';

/** The English text of Cancel's question over an edit, which marks the chunk that holds the editor's questions. */
const EDIT_QUESTIONS = 'Your changes to this record will be lost.';

/**
 * Writes a text as the build writes it in a chunk, where every letter past ASCII is an escape.
 *
 * @param text - The text.
 * @returns The text as a chunk holds it.
 */
const emitted = (text: string): string =>
  text.replace(
    /[^ -~]/g,
    (letter) => `\\u${letter.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
  );

/**
 * A text that only one file the switch to a language needs holds, by that language: Arabic's own strings, and for
 * English, whose strings every page has, the code that saves the choice.
 */
const SWITCH_FILE: Readonly<Record<AcmeLanguage, string>> = {
  en: 'timeZone:"TimeZone",region:"Region"',
  ar: emitted('تعذّر علينا التأكد من ذلك'),
};

/** What the app says of a language that did not load, by that language, in the other one. */
const SWITCH_FAILED: Readonly<Record<AcmeLanguage, string>> = {
  en: 'تعذّر تحميل الإنجليزية',
  ar: "Couldn't load Arabic",
};

/** The compiled definition of the studio's Definition panel, which marks the chunk that holds it. */
const DEFINITION_PANEL = 'selectors:[["tm-studio-definition"]]';

/**
 * Fails every chunk that holds a text, and lets every other one load.
 *
 * @param page - The page.
 * @param marker - The text.
 * @returns The addresses that failed so far.
 */
async function failChunksWith(page: Page, marker: string): Promise<readonly string[]> {
  const failed: string[] = [];
  await page.route(CHUNK, async (route) => {
    const response = await tmFetchRoute(route);
    if ((await response.text()).includes(marker)) {
      failed.push(route.request().url());
      return route.abort('internetdisconnected');
    }
    return route.fulfill({ response });
  });
  return failed;
}

test.describe('a chunk that fails to load', () => {
  // The worker would answer the chunks from its cache, past the page's
  // route: the failure needs it blocked.
  test.use({ serviceWorkers: 'block' });
  test.afterEach(async ({ page }) => {
    // A flow that held the user's writes has closed its page already.
    if (!page.isClosed()) {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('shows the offline view, whose Try again loads the page', async ({ page, text, cast }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await spendRecovery(page);

    // --- Every chunk fails while the app moves to the home, whose page is not loaded yet ---
    const aborted: string[] = [];
    const abort = (route: Route): Promise<void> => {
      aborted.push(route.request().url());
      return route.abort('internetdisconnected');
    };
    await page.route(CHUNK, abort);
    // A history entry and its popstate: the router's own in-app navigation, with no link to find.
    await page.evaluate(() => {
      history.pushState(null, '', '/1');
      dispatchEvent(new PopStateEvent('popstate', { state: null }));
    });
    const error = page.locator('tm-route-error');
    await expect(error).toBeVisible();
    expect(aborted.length).toBeGreaterThan(0);

    // --- The network is back: Try again loads the document, which loads the home ---
    await page.unroute(CHUNK, abort);
    // A mark on this document, which a new document does not carry.
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));
    await error.getByRole('button').click();
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(page.locator('tm-route-error')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry),
    ).toBeUndefined();
  });

  test("shows the search page's view in the rows' place when a part a press loads does not load, whose Try again loads the page", async ({
    page,
    context,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await settleRead(page, 'customers', () => page.goto('/1/customers'));
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await spendRecovery(page);

    // --- Every chunk fails as Filters is pressed, whose panels its first press loads ---
    const aborted: string[] = [];
    const abort = (route: Route): Promise<void> => {
      aborted.push(route.request().url());
      return route.abort('internetdisconnected');
    };
    await page.route(CHUNK, abort);
    await page.locator('tm-search-host [data-tm-filters]').click();
    const error = page.locator('tm-search-host .tm-search-host__region tm-route-error');
    await expect(error).toBeVisible();
    expect(aborted.length).toBeGreaterThan(0);
    // A mark on this document, which a new document does not carry.
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));

    // --- Offline: Try again keeps the view, in this document ---
    await context.setOffline(true);
    await error.getByRole('button').click();
    await expect(error).toBeVisible();
    expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);

    // --- The network is back: Try again loads the document, which shows the rows ---
    await context.setOffline(false);
    await page.unroute(CHUNK, abort);
    await settleRead(page, 'customers', () => error.getByRole('button').click());
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await expect(page.locator('tm-route-error')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry),
    ).toBeUndefined();
  });

  test("never loads the page again over an edit with unsaved changes when the picker's page does not load", async ({
    page,
    cast,
    lang,
    text,
  }) => {
    // The worker is blocked here, so the tenant opens cold, with no warm-up.
    await signInAs(page, cast.admin);
    const client = await openReadingClient(page, '/1');
    const [retail] = await firstRow(page, client, 'centers', 'Id', "Code = 'BU-RTL'");
    await page.goto(`/1/centers/${String(retail)}`);
    await landed(page);
    await enterEdit(page);

    // --- An unsaved change ---
    const code = field(page, 'Code').locator('input');
    await code.fill('UNSAVED');
    await spendRecovery(page);
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));

    // --- Every chunk fails as Advanced search opens, whose page its first press loads ---
    await page.route(CHUNK, (route) => route.abort('internetdisconnected'));
    await field(page, 'ParentId').locator('input[role="combobox"]').click();
    await page.locator('.tm-entity-picker__action').first().click();
    const modal = page.getByRole('dialog').filter({ has: page.locator('tm-lazy-picker-page') });
    const failed = modal.locator('tm-empty-state');
    await expect(failed).toBeVisible();

    // --- Try again says why it does not reload, and closing returns to the edit as it was ---
    const buttons = modal.locator('.tm-button');
    await expect(failed).not.toContainText(BLOCKED[lang]);
    await buttons.last().click();
    await expect(failed).toContainText(BLOCKED[lang]);
    expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(code).toHaveValue('UNSAVED');

    // --- The edit is cancelled: the center keeps its code ---
    await page.locator(DETAILS.cancel).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
  });

  test("says why Cancel can't ask over an edit, keeps the changes, and asks in the same document once it can", async ({
    page,
    cast,
    lang,
    text,
  }) => {
    await signInAs(page, cast.admin);
    const client = await openReadingClient(page, '/1');
    const [retail] = await firstRow(page, client, 'centers', 'Id', "Code = 'BU-RTL'");
    const failed = await failChunksWith(page, EDIT_QUESTIONS);
    await page.goto(`/1/centers/${String(retail)}`);
    // Every chunk passes through this process, so a busy machine takes longer than the usual wait.
    await expect(page.locator(DETAILS.title)).toBeVisible({ timeout: 20_000 });
    await landed(page);
    await enterEdit(page);
    const code = field(page, 'Code').locator('input');
    await code.fill('UNSAVED');
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));

    // --- Cancel: a toast says why nothing is asked, and never that the browser is offline ---
    const question = page.getByRole('alertdialog');
    const toast = page.locator('.tm-toast');
    await page.locator(DETAILS.cancel).click();
    await expect(toast).toHaveCount(1);
    await expect(toast).toContainText(BLOCKED[lang]);
    await expect(question).toHaveCount(0);
    expect(failed.length).toBeGreaterThan(1);
    await expect(code).toHaveValue('UNSAVED');

    // --- The chunk can be had again: Cancel asks, though the browser holds the first load as failed ---
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.locator(DETAILS.cancel).click();
    await question.getByRole('button', { name: text.discard, exact: true }).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);
  });

  test('names the language that did not load over an edit, keeps the edit, and switches on Try again once the edit is done', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await signInAs(page, cast.admin);
    const language = await storedLanguage(page.context());
    await holdUserWrites(page.context());
    try {
      const client = await openReadingClient(page, '/1');
      const [retail] = await firstRow(page, client, 'centers', 'Id', "Code = 'BU-RTL'");
      const failed = await failChunksWith(page, SWITCH_FILE[other]);
      await page.goto(`/1/centers/${String(retail)}`);
      // Every chunk passes through this process, so a busy machine takes longer than the usual wait.
      await expect(page.locator(DETAILS.title)).toBeVisible({ timeout: 20_000 });
      await landed(page);
      await enterEdit(page);
      const code = field(page, 'Code').locator('input');
      await code.fill('UNSAVED');
      await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));

      // --- The pick: no reload over the edit; a toast names the language, and the app stays in its own ---
      const toast = page.locator('.tm-toast');
      await chooseLanguage(page, lang, other);
      await expect(toast).toHaveCount(1);
      await expect(toast).toContainText(SWITCH_FAILED[other]);
      await expect(toast).toContainText(BLOCKED[lang]);
      expect(failed.length).toBeGreaterThan(0);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);

      // --- Try again over the edit: the toast comes back, and the edit stays ---
      const retry = toast.locator('.tm-toast__action');
      await retry.click();
      await expect(toast).toContainText(SWITCH_FAILED[other]);
      await expect(code).toHaveValue('UNSAVED');
      expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);

      // --- The edit is done and the file can be had: Try again lands in the language, by whichever way the browser has ---
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.locator(DETAILS.cancel).click();
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: text.discard, exact: true })
        .click();
      await expect(page.locator(DETAILS.edit)).toBeVisible();
      await retry.click();
      await expect(page.locator('html')).toHaveAttribute('lang', other, { timeout: 20_000 });
      await expect(page.locator(DETAILS.edit)).toBeVisible({ timeout: 20_000 });
      await expect(toast).toHaveCount(0);
    } finally {
      await releaseUserWrites(page);
      await restoreLanguage(page.context(), language);
    }
  });

  test('says in a toast why the bell does not open, whose Try again stays while offline and then loads the page', async ({
    page,
    context,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    const failed = await failChunksWith(page, BELL_PANEL);
    await page.goto('/1/customers');
    // Every chunk passes through this process, so a busy machine takes longer than the usual wait.
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible({
      timeout: 20_000,
    });

    // --- The press: no panel, and one toast that says so, with Try again ---
    const toast = page.locator('.tm-toast');
    await spendRecovery(page);
    await attentionButton(page, 'bell').click();
    await expect(toast).toHaveCount(1);
    expect(failed.length).toBeGreaterThan(0);
    await expect(attentionPanel(page, 'bell')).toHaveCount(0);
    await expect(attentionButton(page, 'bell')).toHaveAttribute('aria-expanded', 'false');

    // --- Offline, Try again keeps the document and the toast ---
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));
    await context.setOffline(true);
    const retry = toast.locator('.tm-toast__action');
    await retry.click();
    await expect(toast).toHaveCount(1);
    await expect(retry).toBeVisible();
    expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);

    // --- The network is back: Try again loads the document, whose bell opens ---
    await context.setOffline(false);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await retry.click();
    await expect
      .poll(() => page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry ?? null))
      .toBeNull();
    await attentionButton(page, 'bell').click();
    await expect(attentionPanel(page, 'bell')).toBeVisible();
  });

  test("shows the offline view in the place of the report studio's Definition panel, whose Try again loads the page", async ({
    page,
    context,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    await spendRecoveryOnLoad(page);
    const failed = await failChunksWith(page, DEFINITION_PANEL);
    await page.goto('/1/reports/new?root=acme.Customer');

    // --- The panel's place says why, with Try again; the rest of the studio is there ---
    const error = page.locator('.tm-report-studio__definition tm-route-error');
    await expect(error).toBeVisible({ timeout: 20_000 });
    expect(failed).toHaveLength(1);
    await expect(page.locator('tm-path-picker li[role="treeitem"]').first()).toBeVisible();

    // --- Offline, Try again keeps the view, in this document ---
    await page.evaluate(() => ((window as AcmeRetryWindow).__acmeBeforeRetry = true));
    await context.setOffline(true);
    await error.getByRole('button').click();
    await expect(error).toBeVisible();
    expect(await page.evaluate(() => (window as AcmeRetryWindow).__acmeBeforeRetry)).toBe(true);

    // --- The network is back: Try again loads the document, whose panel is there ---
    await context.setOffline(false);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await error.getByRole('button').click();
    await expect(page.locator('tm-studio-definition [data-section="general"]')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('tm-route-error')).toHaveCount(0);
  });

  test("keeps a page's action bar usable when its buttons' code fails to load", async ({
    page,
    cast,
  }) => {
    // --- The chunk that holds the bar's deferred view fails; every other chunk loads ---
    const failed: string[] = [];
    await page.route(CHUNK, async (route) => {
      const response = await tmFetchRoute(route);
      if ((await response.text()).includes(BAR_VIEW)) {
        failed.push(route.request().url());
        return route.abort('internetdisconnected');
      }
      return route.fulfill({ response });
    });
    await signInAs(page, cast.admin);
    await page.goto('/1/reports/acme-credit-exposure');
    // Every chunk passes through this process, so a busy machine takes longer than the usual wait.
    await expect(page.locator('main h1')).toBeVisible({ timeout: 20_000 });

    // --- The live fallback: its primary actions usable, and one More trigger, which says why it is disabled ---
    const bar = page.locator('main tm-page-action-bar');
    const more = bar.locator('.tm-page-action-bar__more:visible');
    await expect(more).toHaveCount(1);
    // Disabled with its reason, so focusable: aria-disabled, never the native attribute.
    await expect(more).toHaveAttribute('aria-disabled', 'true');
    await expect(more).not.toHaveAttribute('disabled');
    expect(failed).toHaveLength(1);
    const live = bar.locator('.tm-page-action-bar__button:visible');
    expect(await live.count()).toBeGreaterThan(0);
    for (const button of await live.all()) {
      await expect(button).toBeEnabled();
      await expect(button).toHaveAttribute('data-tm-action');
    }
    // The stand-in stays, hidden, since the view that would drop it never drew.
    await expect(bar.locator('.tm-page-action-bar__standin')).toBeHidden();
    await expect(bar.locator('.tm-page-action-bar__standin')).toHaveCount(1);
  });
});
