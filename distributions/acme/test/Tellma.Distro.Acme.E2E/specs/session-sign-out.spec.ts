// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { request as httpsRequest } from 'node:https';

import { type BrowserContext, type Page, type Route } from '@playwright/test';
import {
  openTabs,
  signInAs,
  tmE2eHost,
  tmPolledBootFacts,
  tmSignInToIdentityAs,
} from '@tellma/core-testing/e2e';

import {
  type AcmeLanguage,
  type AcmeText,
  blockServiceWorker,
  expect,
  sessionEndedDialog,
  test,
} from '../support/acme';
import { enrollPasskey, stepUp } from '../support/admin';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_TEXT,
  drafted,
  enterEdit,
  field,
  freshAmount,
  landed,
} from '../support/details';
import { SHELL_TEXT, openSessionMenu, shownFrame, watchFrame } from '../support/shell';
import { type WatchedTab, openTab, watchHub } from '../support/tabs';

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
// §8.5). A sign-in over the live session, a step-up's or another, ends that
// session too, yet the browser goes on under the new one: the user's other
// tab keeps its unsaved change and its realtime connection, also when the
// new cookie comes late, and another user's sign-in restarts the tab as
// that user. A sign-out ends every session the identity session started, so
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
 * The drafts a tab holds, of any user.
 *
 * @param page - The tab.
 * @returns Their session-storage keys.
 */
function keptDrafts(page: Page): Promise<readonly string[]> {
  return page.evaluate(() =>
    Object.keys(sessionStorage).filter((key) => key.startsWith('tm.draft:')),
  );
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

/** The BFF's callback, whose answer sets the cookies of the session a sign-in starts. */
const SIGN_IN_CALLBACK = '/signin-oidc';

/**
 * How long a held sign-in's answer stays behind the realtime push that the
 * old session ended: far longer than either takes on a loopback, and shorter
 * than the tabs wait for the new cookie.
 */
const HELD_ANSWER_MS = 1_500;

/** A sign-in whose answer the flow holds between the server and the browser. */
interface HeldSignIn {
  /** Settles once the server has answered: the old session has ended, and the browser has not heard of the new one. */
  readonly answered: Promise<void>;
  /** Hands the answer, with the new session's cookies, to the browser. */
  readonly release: () => void;
}

/**
 * Holds the answer of a tab's next sign-in callback. The callback is reached
 * by redirects, which Playwright's routes do not see, and a browser stores an
 * answer's cookies before a debugger can hold it; so the flow sends the
 * callback itself, with the browser's cookies, and gives the browser the
 * answer when it is released.
 *
 * @param page - The tab that signs in.
 * @returns The hold, once it is in place.
 */
async function holdSignIn(page: Page): Promise<HeldSignIn> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let settle!: () => void;
  let refuse!: (error: unknown) => void;
  const answered = new Promise<void>((resolve, reject) => {
    settle = resolve;
    refuse = reject;
  });
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Fetch.requestPaused', ({ requestId, request }) => {
    void (async () => {
      const cookies = await page.context().cookies(request.url);
      const answer = await new Promise<{
        readonly status: number;
        readonly headers: { name: string; value: string }[];
      }>((resolve, reject) => {
        httpsRequest(
          request.url,
          {
            method: request.method,
            // The host serves the development certificate, which this process does not trust.
            rejectUnauthorized: false,
            headers: {
              ...request.headers,
              Cookie: cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; '),
            },
          },
          (response) => {
            response.resume();
            const raw = response.rawHeaders;
            resolve({
              status: response.statusCode ?? 0,
              // The raw list alternates names and values, and keeps each cookie a header of its own.
              headers: raw.flatMap((name, i) =>
                i % 2 === 0 ? [{ name, value: raw[i + 1]! }] : [],
              ),
            });
          },
        )
          .on('error', reject)
          .end();
      });
      settle();
      await released;
      await cdp.send('Fetch.fulfillRequest', {
        requestId,
        responseCode: answer.status,
        responseHeaders: answer.headers,
      });
      await cdp.detach();
    })().catch(refuse);
  });
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: `*${SIGN_IN_CALLBACK}*`, requestStage: 'Request' }],
  });
  return { answered, release };
}

/** The user's other tabs while one tab signs in again: the leader with an unsaved change, and the tab that signs in. */
interface SignInAgainTabs {
  /** The tab whose realtime connection serves the user's tabs, editing the customer. */
  readonly leader: WatchedTab;
  /** The amount the leader typed and did not save. */
  readonly amount: string;
}

/**
 * Opens another tab of the page's context on the customer's edit, holding an
 * unsaved change and the user's realtime connection.
 *
 * @param page - The tab that signs in again later, signed in; it ends on the path given.
 * @param path - Where that tab waits.
 * @param code - The customer the other tab edits.
 * @returns The other tab.
 */
async function dirtyLeader(page: Page, path: string, code: string): Promise<SignInAgainTabs> {
  const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
  await page.goto('/1');
  const id = await customerId(page, (await call).headers()['tellma-client']!, code);
  const leader = await openTab(page.context(), `/1/customers/${id}`);
  // The first tab's reload lets go of the lead, which the only other tab takes.
  await page.goto(path);
  await expect.poll(() => leader.hub.connected(), { timeout: HUB_CONNECT_MS }).toBe(true);
  await landed(leader.page);
  await enterEdit(leader.page);
  const amount = String(freshAmount());
  const input = field(leader.page, 'CreditLimit').locator('input');
  await input.fill(amount);
  await input.blur();
  await expect.poll(() => drafted(leader.page, amount)).toBe(true);
  return { leader, amount };
}

/**
 * Checks that the leader went on under the user's new session: its realtime
 * connection came back, it still edits the customer with the change it held,
 * and it is signed in.
 *
 * @param tabs - The leader and its unsaved amount.
 */
async function wentOn({ leader, amount }: SignInAgainTabs): Promise<void> {
  const { page, hub } = leader;
  await expect
    .poll(() => hub.connectedAt().length > 1 && hub.connected(), {
      message: `the other tab connected again; it is at ${page.url()}`,
      timeout: HUB_CONNECT_MS,
    })
    .toBe(true);
  expect(new URL(page.url()).pathname).toMatch(/^\/1\/customers\/\d+$/);
  await expect(sessionEndedDialog(page)).toHaveCount(0);
  await expect(page.locator(DETAILS.save)).toBeVisible();
  expect(await drafted(page, amount), 'the unsaved change is kept').toBe(true);
  await signedIn(page);
}

/**
 * Checks that the context still holds a signed-in user's profile.
 *
 * @param page - A tab of the context.
 */
async function signedIn(page: Page): Promise<void> {
  expect(
    (await page.context().cookies()).some((cookie) => cookie.name === 'tellma.profile'),
    'the profile cookie is kept',
  ).toBe(true);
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
    await enrollPasskey(page);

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

  test("a step-up in one tab leaves the user's other tab signed in, with its unsaved change and its realtime connection", async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.session);
    await enrollPasskey(page);
    const tabs = await dirtyLeader(page, '/1/roles/new', DETAILS_CUSTOMERS[lang].signOut);

    // --- The tab steps up: the server replaces the session both tabs ran under ---
    const name = `E2E step-up beside ${Date.now()}`;
    await page.locator('[data-tm-field="Name"] input').first().fill(name);
    await page.locator(DETAILS.save).click();
    await stepUp(page, lang);

    // --- Both tabs go on: the one that stepped up with its own edit, and the other with its ---
    await expect(page.locator('[data-tm-field="Name"] input').first()).toHaveValue(name);
    await wentOn(tabs);
    await expect(page.locator(DETAILS.save)).toBeVisible();
  });

  test("a second sign-in whose cookie arrives late signs out none of the user's tabs, not even one the server refuses meanwhile", async ({
    page,
    cast,
    lang,
    text,
  }) => {
    await signInAs(page, cast.session);
    const tabs = await dirtyLeader(page, '/1', DETAILS_CUSTOMERS[lang].signOut);
    const idle = await openTab(page.context(), '/1/customers/new');
    const customers = idle.page.getByRole('link', { name: text.customers });
    await expect(customers).toBeVisible();
    await idle.page.waitForLoadState('networkidle');

    // --- The server ends the old session and tells the leader; the browser still holds its cookie ---
    const held = await holdSignIn(page);
    const refused = idle.page.waitForResponse((response) => response.status() === 401);
    const signIn = page.goto(`/bff/login?returnUrl=%2F1&ui_locales=${lang}`);
    await held.answered;
    await expect.poll(() => tabs.leader.hub.connected()).toBe(false);

    // --- Another tab calls the server in the gap, and is refused ---
    await customers.click();
    await refused;
    await page.waitForTimeout(HELD_ANSWER_MS);
    held.release();
    await signIn;

    // --- Every tab goes on under the new session ---
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await wentOn(tabs);
    // It reloaded where it was: on the list it asked for, or on the page it was leaving.
    await expect(sessionEndedDialog(idle.page)).toHaveCount(0);
    await expect(idle.page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(idle.page).toHaveURL(/\/1\/customers(?:\/new)?$/);
  });

  test("another user's sign-in over the session restarts the other tab as that user", async ({
    page,
    newContext,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.session);
    const { leader } = await dirtyLeader(page, '/1', DETAILS_CUSTOMERS[lang].signOut);

    // --- The identity engine now knows the other user, while the app's session is still the first's ---
    const identity = await newContext();
    await tmSignInToIdentityAs(identity, cast.other);
    await page.context().addCookies(await identity.cookies());
    await page.goto(`/bff/login?returnUrl=%2F&ui_locales=${lang}`);

    await expect
      .poll(async () => (await tmPolledBootFacts(leader.page)).email, { timeout: HUB_CONNECT_MS })
      .toBe(cast.other);
    expect(await keptDrafts(leader.page), "the first user's drafts are gone").toEqual([]);
    await signedIn(page);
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
    // --- The logout held: the other tabs' overlay is drawn in a frame that their departure, a moment
    // after an answered logout, can come before ---
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.context().route(
      (url) => url.pathname === '/bff/logout',
      async (route) => {
        await released;
        await route.fallback();
      },
    );
    await editIn(a, id);
    const held = await holdSave(a);
    await a.locator(DETAILS.save).click();
    const save = await held.save;

    // --- The sign-out waits for the save, and says so; only the requests from the click on count ---
    order.length = 0;
    await signOut(c, lang);
    await expect(c.locator('tm-busy-overlay')).toContainText(SIGN_OUT_TEXT[lang].waiting);

    // --- The save lands: every other tab shows the sign-out's overlay, well before it would lift it ---
    await save.continue();
    await expect
      .poll(() => [overlays.has(a), overlays.has(b)], {
        message: 'tabs A and B show the overlay',
        timeout: 10_000,
      })
      .toEqual([true, true]);

    // --- The logout goes through: every tab signs out, with no question ---
    release();
    await allSignedOut(tabs, text);

    // --- A telemetry batch left after the click and before the logout ---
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
