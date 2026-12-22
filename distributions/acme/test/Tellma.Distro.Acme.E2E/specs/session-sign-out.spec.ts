// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Page, type Route } from '@playwright/test';
import { openTabs, signInAs, tmE2eHost } from '@tellma/core-testing/e2e';

import {
  type AcmeLanguage,
  type AcmeText,
  blockServiceWorker,
  expect,
  sessionEndedDialog,
  test,
} from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_TEXT,
  enterEdit,
  field,
  freshAmount,
  landed,
} from '../support/details';
import { SHELL_TEXT, openSessionMenu, shownFrame, watchFrame } from '../support/shell';
import { watchHub } from '../support/tabs';

// The session's flows that end or step up the session (spec 0024 §8.3,
// §8.4; spec 0031 §8.6, §11.2): a save the server refuses for want of a
// stronger sign-in asks for it, and the user who confirms with a passkey
// comes back to the edit and saves it; and a sign-out across three tabs
// shows its overlay in the click's frame, asks once when a save fails or an
// idle tab holds unsaved changes, and waits for a running save that
// succeeds, then leaves with no question, every other tab showing the
// overlay before it leaves and the telemetry batch going before the BFF's
// logout; and a sign-out in another browser reaches every tab here through
// the leader's hub, which signs them all out with no question (spec 0024
// §8.5). A sign-out ends every session the identity session started, so
// each project's flows sign in as its own session tester, whom no other
// flow signs in, one at a time; the sign-out in another browser signs in as
// the project's elsewhere tester instead. Each sign-out costs the next
// sign-in an email code, and the identity engine sends a user at most five
// an hour: the session tester's block asks for three on a fresh host, so a
// retry after a late failure stays within the five.
//
// A sign-out ends the identity session too, and the identity engine refuses
// that session's cookie wherever a browser kept it: the suite's kept sign-in
// is such a cookie once a flow signed out, so the next sign-in round trip
// reaches the engine's sign-in page and signs in again with an email code.
// The file's last flow checks exactly that, with a cookie it kept itself.

/** What the sign-out flows match beyond the suite's texts, in a project's language. */
interface SignOutText {
  /** The overlay's label while a save runs. */
  readonly waiting: string;
  /** The confirm's title when a tab holds unsaved changes. */
  readonly dirtyTitle: string;
  /** The overlay's label in a tab another tab's sign-out reached. */
  readonly signingOut: string;
}

/** The sign-out texts in each language, as the app's string packs word them. */
const SIGN_OUT_TEXT: Readonly<Record<AcmeLanguage, SignOutText>> = {
  en: {
    waiting: 'Waiting for a save to finish…',
    dirtyTitle: 'Sign out and discard unsaved changes?',
    signingOut: 'Signing out…',
  },
  ar: {
    waiting: 'جارٍ انتظار انتهاء الحفظ…',
    dirtyTitle: 'تسجيل الخروج وتجاهل التغييرات غير المحفوظة؟',
    signingOut: 'جارٍ تسجيل الخروج…',
  },
};

/** The customers' save route, as the app calls it. */
const SAVE_ROUTE = '**/1/api/web/customers/save';

/** The BFF's cookies, which the identity engine's sign-in is kept apart from. */
const APP_SESSION_COOKIES: readonly string[] = ['__Host-tellma.session', 'tellma.profile'];

/** The identity engine's sign-in cookie, the one the kept-cookie flow is about. */
const IDENTITY_SSO_COOKIE = 'tellma.identity.sso.inproc';

/** The identity engine's sign-in page. */
const IDENTITY_SIGN_IN = /\/id\/Identity\/Account\/Login(?:$|[?#])/;

/** How long the leader tab may take to connect to the hub, on a busy machine. */
const HUB_CONNECT_MS = 30_000;

/** The session-storage key of the session end a tab keeps for its next start's telemetry. */
const SESSION_END_KEY = 'tm.session.end';

/**
 * The session end a tab keeps for the telemetry of its next start: how its
 * session ended, as it heard it.
 *
 * @param page - The tab.
 * @returns The kept end, or `null` when it keeps none.
 */
async function keptSessionEnd(page: Page): Promise<unknown> {
  return page.evaluate((key) => {
    const text = sessionStorage.getItem(key);
    return text === null ? null : (JSON.parse(text) as unknown);
  }, SESSION_END_KEY);
}

/**
 * Checks that the session outlived a cancelled sign-out: the tab reloads
 * onto the tenant's home, still signed in.
 *
 * @param page - The tab.
 * @param text - The project's texts.
 */
async function stillSignedIn(page: Page, text: AcmeText): Promise<void> {
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
}

/**
 * Opens three tabs of the context on the tenant's home, signed in as the
 * session tester, and the tester's customer's id.
 *
 * @param page - The test's page, which signs the context in and becomes tab A.
 * @param user - The session tester.
 * @param code - The customer the flows edit.
 * @returns The three tabs and the customer's id.
 */
async function threeTabs(
  page: Page,
  user: string,
  code: string,
): Promise<{ readonly tabs: readonly [Page, Page, Page]; readonly id: number }> {
  await signInAs(page, user);
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  const client = (await call).headers()['tellma-client']!;
  const id = await customerId(page, client, code);
  const [b, c] = await openTabs(page.context(), 2, '/1');
  return { tabs: [page, b!, c!], id };
}

/**
 * Edits the customer's credit limit in a tab.
 *
 * @param page - The tab.
 * @param id - The customer's id.
 */
async function editIn(page: Page, id: number): Promise<void> {
  await page.goto(`/1/customers/${id}`);
  await landed(page);
  await enterEdit(page);
  const input = field(page, 'CreditLimit').locator('input');
  await input.fill(String(freshAmount()));
  await input.blur();
}

/**
 * Holds the tab's next customer save at the network.
 *
 * @param page - The tab.
 * @returns The hold, once the route is in place: its `save` settles with the
 * held save once the tab sends it. The promise is wrapped, since an async
 * function's result would otherwise wait for it.
 */
async function holdSave(page: Page): Promise<{ readonly save: Promise<Route> }> {
  let held!: (route: Route) => void;
  const save = new Promise<Route>((resolve) => (held = resolve));
  await page.context().route(SAVE_ROUTE, (route) => held(route), { times: 1 });
  return { save };
}

/**
 * Starts the sign-out from a tab's session menu.
 *
 * @param page - The tab.
 * @param lang - The project's language.
 */
async function signOut(page: Page, lang: AcmeLanguage): Promise<void> {
  const menu = await openSessionMenu(page, lang);
  await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].signOut }).click();
}

/**
 * Waits until every tab has left for the signed-out page.
 *
 * @param tabs - The tabs.
 * @param text - The project's texts.
 */
async function allSignedOut(tabs: readonly Page[], text: AcmeText): Promise<void> {
  for (const tab of tabs) {
    await expect(tab.getByRole('heading', { level: 1, name: text.signedOut })).toBeVisible({
      timeout: 30_000,
    });
  }
}

/**
 * Records, across every document of the context, the tabs whose busy
 * overlay ever showed a label, however briefly: the overlay stays in the
 * document and is active while it shows. A tab's record outlives its
 * document, so a tab that already left still counts.
 *
 * @param context - The context.
 * @param label - The label, so another run's overlay, such as a save's, does not count.
 * @returns The tabs, filled in as their overlays show the label.
 */
async function recordOverlay(context: BrowserContext, label: string): Promise<ReadonlySet<Page>> {
  const seen = new Set<Page>();
  await context.exposeBinding('__acmeOverlayShown', ({ page }) => {
    seen.add(page);
  });
  await context.addInitScript((shown) => {
    const report = (window as { __acmeOverlayShown?: () => void }).__acmeOverlayShown;
    const observer = new MutationObserver(() => {
      const overlay = document.querySelector('tm-busy-overlay.tm-busy-overlay--active');
      if (overlay?.textContent?.includes(shown)) {
        observer.disconnect();
        report?.();
      }
    });
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      characterData: true,
    });
  }, label);
  return seen;
}

test.describe('session sign-out and step-up', () => {
  // One session tester per project: its flows run one at a time.
  test.describe.configure({ mode: 'serial' });
  // The worker's install would hold the details pages' lazy chunks behind the click-frame probe and
  // the confirm's wait, and the telemetry flow's routes read the page's own requests. These flows
  // are not about the worker.
  blockServiceWorker();

  test('a step-up save asks for the stronger sign-in and saves on return', async ({
    page,
    cast,
    lang,
  }) => {
    const words = DETAILS_TEXT[lang];
    await signInAs(page, cast.session);

    // --- A passkey for the session tester, on this context's own authenticator ---
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });
    await page.goto('/id/Identity/Account/RegisterPasskey');
    await page.locator('#enroll-button').click();
    await expect(page).not.toHaveURL(/\/RegisterPasskey/);

    // --- A new role: its save needs a stronger sign-in than the email code gave ---
    await page.goto('/1/roles/new');
    const name = `E2E step-up ${Date.now()}`;
    await page.locator('[data-tm-field="Name"] input').first().fill(name);
    const refused = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/roles/save'),
    );
    await page.locator(DETAILS.save).click();
    expect((await refused).status()).toBe(401);
    const dialog = page.getByRole('alertdialog', { name: words.stepUpTitle });
    await expect(dialog).toBeVisible();

    // --- Continue: the passkey answers the stronger sign-in, and the edit comes back ---
    await dialog.getByRole('button', { name: words.stepUpContinue }).click();
    await page.waitForURL(/\/id\/Identity\/Account\/Login/);
    const passkey = page.locator('#passkey-button');
    // The login page may run the ceremony on load, and the authenticator answers at once.
    await passkey.click({ timeout: 5_000 }).catch(() => undefined);
    await page.waitForURL(/\/1\/roles\/new/, { timeout: 30_000 });
    await expect(page.locator(DETAILS.save)).toBeVisible();
    await expect(page.locator('[data-tm-field="Name"] input').first()).toHaveValue(name);

    // --- Saved, on the user's next Save ---
    const saved = page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith('/roles/save'),
    );
    await page.locator(DETAILS.save).click();
    expect((await saved).status()).toBe(200);
    await expect(page.locator(DETAILS.edit)).toBeFocused();
    await expect(page).not.toHaveURL(/\/roles\/new/);
  });

  test('sign-out across three tabs: a save that fails shows the confirm', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const { tabs, id } = await threeTabs(page, cast.session, DETAILS_CUSTOMERS[lang].signOut);
    const [a, , c] = tabs;
    await editIn(a, id);
    const held = await holdSave(a);
    await a.locator(DETAILS.save).click();
    const save = await held.save;
    await signOut(c, lang);
    await expect(c.locator('tm-busy-overlay')).toContainText(SIGN_OUT_TEXT[lang].waiting);

    // --- The save fails, so the edit stays unsaved: the confirm asks once, and Cancel keeps the session ---
    await save.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 500, code: 'internal' }),
    });
    const confirm = c.getByRole('alertdialog');
    await expect(confirm).toContainText(SIGN_OUT_TEXT[lang].dirtyTitle);
    await confirm.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(c.locator('tm-busy-overlay.tm-busy-overlay--active')).toHaveCount(0);
    await stillSignedIn(c, text);
  });

  test('sign-out across three tabs: a dirty idle tab shows the confirm at once', async ({
    page,
    cast,
    lang,
  }) => {
    const { tabs, id } = await threeTabs(page, cast.session, DETAILS_CUSTOMERS[lang].signOut);
    const [, b, c] = tabs;
    await editIn(b, id);

    // --- Nothing saves, so the confirm asks at once ---
    await signOut(c, lang);
    const confirm = c.getByRole('alertdialog');
    await expect(confirm).toContainText(SIGN_OUT_TEXT[lang].dirtyTitle, { timeout: 2_000 });
    await expect(c.locator('tm-busy-overlay.tm-busy-overlay--active')).toHaveCount(0);
  });

  test("sign-out across three tabs: the acting tab shows the overlay in the click's frame @perf", async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const { tabs, id } = await threeTabs(page, cast.session, DETAILS_CUSTOMERS[lang].signOut);
    const [a, , c] = tabs;
    await editIn(a, id);
    const held = await holdSave(a);
    await a.locator(DETAILS.save).click();
    const save = await held.save;

    // --- The overlay, in the click's frame, while the save runs ---
    const menu = await openSessionMenu(c, lang);
    await watchFrame(c, 'click', 'tm-busy-overlay.tm-busy-overlay--active');
    await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].signOut }).click();
    const frame = await shownFrame(c, 'the sign-out overlay');
    test.info().annotations.push({
      type: 'feedback frames',
      description: JSON.stringify({ signOut: frame }),
    });
    expect(frame, 'the sign-out overlay').toBeLessThanOrEqual(1);

    // --- The save fails and the confirm's Cancel keeps the session, for the next flow ---
    await save.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 500, code: 'internal' }),
    });
    const confirm = c.getByRole('alertdialog');
    await expect(confirm).toContainText(SIGN_OUT_TEXT[lang].dirtyTitle);
    await confirm.getByRole('button', { name: text.cancel, exact: true }).click();
    await expect(confirm).toBeHidden();
    await stillSignedIn(c, text);
  });

  test('sign-out across three tabs: a running save that succeeds signs out with no question, every other tab shows the overlay, and the telemetry batch leaves before the logout', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const overlays = await recordOverlay(page.context(), SIGN_OUT_TEXT[lang].signingOut);
    const { tabs, id } = await threeTabs(page, cast.session, DETAILS_CUSTOMERS[lang].signOut);
    const [a, b, c] = tabs;
    const order: string[] = [];
    c.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith('/api/client-telemetry') || path === '/bff/logout') {
        order.push(path === '/bff/logout' ? 'logout' : 'telemetry');
      }
    });
    await editIn(a, id);
    const held = await holdSave(a);
    await a.locator(DETAILS.save).click();
    const save = await held.save;

    // --- The sign-out waits for the save, and says so; only the requests from the click on count ---
    order.length = 0;
    await signOut(c, lang);
    await expect(c.locator('tm-busy-overlay')).toContainText(SIGN_OUT_TEXT[lang].waiting);

    // --- The save lands: every tab signs out, with no question ---
    await save.continue();
    await allSignedOut(tabs, text);

    // --- Every other tab showed the sign-out's overlay before it left; a telemetry batch left after
    // the click and before the logout ---
    expect(overlays.has(a), 'tab A showed the overlay').toBe(true);
    expect(overlays.has(b), 'tab B showed the overlay').toBe(true);
    expect(order).toContain('logout');
    expect(
      order.indexOf('telemetry'),
      `the requests' order: ${order.join(', ')}`,
    ).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('telemetry')).toBeLessThan(order.indexOf('logout'));
  });

  test("after a sign-out, the ended session's kept identity cookie asks for a sign-in, and the tester signs in again", async ({
    browser,
    page,
    cast,
    lang,
    text,
  }) => {
    await signInAs(page, cast.session);
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();

    // --- The identity engine's cookies as the context holds them, before the sign-out ends their session ---
    const kept = (await page.context().cookies()).filter(
      (cookie) => !APP_SESSION_COOKIES.includes(cookie.name),
    );
    expect(
      kept.map((cookie) => cookie.name),
      "the context holds the identity engine's sign-in",
    ).toContain(IDENTITY_SSO_COOKIE);
    await signOut(page, lang);
    await allSignedOut([page], text);

    // --- Another browser still holding them: the round trip stops at the sign-in page, with no failure ---
    const other = await browser.newContext({
      baseURL: tmE2eHost().origin,
      ignoreHTTPSErrors: true,
    });
    try {
      await other.addCookies(kept);
      const tab = await other.newPage();
      const failures: string[] = [];
      tab.on('response', (response) => {
        if (response.request().isNavigationRequest() && response.status() >= 500) {
          failures.push(`${response.status()} at ${response.url()}`);
        }
      });
      await tab.goto('/bff/login?returnUrl=%2Ftenants&ui_locales=en');
      await expect(tab).toHaveURL(IDENTITY_SIGN_IN);
      expect(failures).toEqual([]);
      expect(
        (await other.cookies()).some((cookie) => cookie.name === APP_SESSION_COOKIES[0]),
        'the other browser holds no app session',
      ).toBe(false);
      expect(
        (await other.cookies()).some((cookie) => cookie.name === IDENTITY_SSO_COOKIE),
        "the identity engine deleted the ended session's cookie",
      ).toBe(false);
    } finally {
      await other.close();
    }

    // --- The suite's kept sign-in is that ended one too: signing in again asks for a code, and lands signed in ---
    await signInAs(page, cast.session);
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
  });
});

test.describe('signed out elsewhere', () => {
  // Its tester's sign-outs end only its own sessions, and its sign-ins' email codes are its own, so
  // it runs beside the session tester's block. The leader's hub connection is the flow's subject,
  // not the worker.
  blockServiceWorker();

  test('signed out elsewhere: the sign-out reaches every tab', async ({
    page,
    cast,
    lang,
    text,
    newContext,
  }) => {
    // --- Here: three tabs of the elsewhere tester, the leader among them connected to the hub ---
    await signInAs(page, cast.elsewhere);
    const hubs = [watchHub(page)];
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    for (const tab of await openTabs(page.context(), 2, '/1')) {
      // Each tab's watch starts at its first navigation's end: a tab that leads later opens its connection then.
      hubs.push(watchHub(tab));
    }
    const tabs = hubs.map((hub) => hub.page);
    await expect
      .poll(() => hubs.some((hub) => hub.connected()), { timeout: HUB_CONNECT_MS })
      .toBe(true);

    // --- Elsewhere: another browser signed in from the same identity sign-in signs out ---
    // The kept identity sign-in gives both browsers' app sessions one identity session, which
    // the other browser's sign-out ends: the server ends this browser's sessions with it and
    // tells their hub connections.
    const elsewhere = await newContext();
    const other = await elsewhere.newPage();
    await signInAs(other, cast.elsewhere);
    await other.goto('/1');
    await expect(other.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await signOut(other, lang);
    await allSignedOut([other], text);

    // --- Every tab here signs out, with no question and no session-ended dialog ---
    await allSignedOut(tabs, text);
    for (const tab of tabs) {
      await expect(sessionEndedDialog(tab)).toHaveCount(0);
    }
    expect(
      (await page.context().cookies()).some((cookie) => cookie.name === 'tellma.profile'),
      'the profile cookie is gone',
    ).toBe(false);

    // --- The leader heard it from the server, and told the other tabs ---
    const ends = (await Promise.all(tabs.map(keptSessionEnd))).map((end) => JSON.stringify(end));
    const heard = (origin: string): number =>
      ends.filter((end) => end === JSON.stringify({ event: 'signed-out', origin })).length;
    expect(heard('elsewhere'), `the tabs' kept session ends: ${ends.join(', ')}`).toBe(1);
    expect(heard('other-tab'), `the tabs' kept session ends: ${ends.join(', ')}`).toBe(
      tabs.length - 1,
    );
  });
});
