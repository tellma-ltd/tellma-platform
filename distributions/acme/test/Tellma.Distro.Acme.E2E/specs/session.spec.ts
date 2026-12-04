// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type BrowserContext, type Page } from '@playwright/test';
import {
  openTabs,
  signInAs,
  tmBootFacts,
  tmBootRecord,
  tmExpireSession,
  tmSignInToIdentityAs,
  tmStoredDocs,
  warmUp,
} from '@tellma/core-testing/e2e';

import {
  comeIntoViewUntil,
  expect,
  expireInApp,
  sessionEndedDialog,
  stopAtSignIn,
  test,
} from '../support/acme';
import { SHELL_TEXT, openSessionMenu, shownFrame, watchFrame } from '../support/shell';

// The session flows (spec 0024 §13): what an expiry deletes, a changed user,
// the other tabs on a new session, another user signing in from the
// session-ended dialog, and a sign-out across three tabs. The flows that need
// a later spec's surfaces are listed at the end as pending.

/** The busy overlay while it shows. */
const ACTIVE_OVERLAY = '.tm-busy-overlay--active';

/** A sign-out's three tabs, its BFF logout held until the flow lets it go. */
interface SignOutTabs {
  /** The tabs: the one that signs out first, then the two others. */
  readonly tabs: readonly Page[];
  /** Lets the held logout reach the server. */
  readonly release: () => void;
}

/**
 * Opens three tabs of the user's on the live tenant, the first on its home
 * and the others on Customers, and holds the BFF's logout until the flow
 * releases it, so each tab's state while the sign-out runs can be read. The
 * identity engine's end-session page answers with the app's signed-out page:
 * the engine's own sign-in, which later sign-ins of the run start from, never
 * ends.
 *
 * @param page - The test's page, which becomes the first tab.
 * @param context - Its context.
 * @param email - The user.
 * @returns The tabs and the release.
 */
async function signOutTabs(
  page: Page,
  context: BrowserContext,
  email: string,
): Promise<SignOutTabs> {
  await signInAs(page, email);
  await warmUp(page, '/1');
  const others = await openTabs(context, 2, '/1/customers');
  // The first tab's telemetry pipeline loads at idle after its first render;
  // the sign-out's batch goes through it.
  await page.bringToFront();
  await page.waitForLoadState('networkidle');
  await page.evaluate(
    () => new Promise<void>((resolve) => requestIdleCallback(() => setTimeout(resolve, 500))),
  );

  // --- The logout held, and the identity engine's end-session answered by the app ---
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await context.route(
    (url) => url.pathname === '/bff/logout',
    async (route) => {
      await released;
      await route.fallback();
    },
  );
  await context.route(
    (url) => url.pathname.endsWith('/connect/endsession'),
    (route) =>
      route.fulfill({
        status: 302,
        headers: { location: new URL('/signed-out', route.request().url()).href },
      }),
  );
  return { tabs: [page, ...others], release };
}

test.describe('session', () => {
  test("an expired session deletes the user's stored data before it leaves to sign in", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const { sub } = await tmBootFacts(page);
    expect(await tmStoredDocs(page, `u:${sub}/`)).not.toEqual([]);
    await tmExpireSession(page.context());
    await stopAtSignIn(page.context());

    await page.goto('/1');

    await expect(page).toHaveTitle('Sign-in stopped');
    expect(new URL(page.url()).pathname).toBe('/bff/login');
    expect(await tmStoredDocs(page, `u:${sub}/`)).toEqual([]);
    expect(await page.evaluate(() => caches.has('tm-images-v1'))).toBe(false);
    const record = await tmBootRecord(page);
    expect(record?.sub ?? null).toBeNull();
    expect(record?.lastTenantId ?? null).toBeNull();
  });

  test("the user's other tabs reload when the session starts again", async ({
    page,
    context,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const [other] = await openTabs(context, 1, '/1/customers');
    await expireInApp(page);
    // The other tab hears of the expiry and shows the dialog too.
    await expect(sessionEndedDialog(other!)).toBeVisible();

    const reloaded = other!.waitForEvent('load');
    await sessionEndedDialog(page).getByRole('button', { name: text.signIn }).click();
    await expect(page).toHaveURL('/1');
    await reloaded;

    await expect(other!.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await expect(sessionEndedDialog(other!)).toHaveCount(0);
    expect((await tmBootFacts(other!)).state).toBe('run');
  });

  test("another user signing in from the session-ended dialog finds none of the previous user's drafts", async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const { sub } = await tmBootFacts(page);
    await page.evaluate((owner) => {
      sessionStorage.setItem(
        `tm.draft:${owner}:t1:customers:new`,
        JSON.stringify({ v: 1, name: 'Unsaved' }),
      );
    }, sub);
    await expireInApp(page);
    // The user's identity sign-in is gone too: the other user signs in here.
    await tmSignInToIdentityAs(page.context(), cast.other);

    await sessionEndedDialog(page).getByRole('button', { name: text.signIn }).click();

    await expect
      .poll(async () => (await tmBootFacts(page)).email, { timeout: 30_000 })
      .toBe(cast.other);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const keys = await page.evaluate(() => Object.keys(sessionStorage));
    expect(keys.filter((key) => key.startsWith(`tm.draft:${sub}:`))).toEqual([]);
  });

  test.describe('cold', () => {
    // On a localhost scope the Angular worker prefetches its whole shell group before it answers
    // any fetch, so a worker registered on the first page would hold the next lazy chunk these
    // tests wait for (the session flows', a restarted tab's) behind that prefetch, which a
    // production scope runs at idle instead. Neither test is about the worker (the ones above
    // warm it up on purpose).
    test.use({ serviceWorkers: 'block' });

    test('a changed user reaches a tab that never came into view', async ({
      page,
      context,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await page.goto('/1');
      await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
      const [hidden] = await openTabs(context, 1, '/1');

      // Another user signs in on the device; only the first tab comes into view.
      await signInAs(page, cast.other);
      await expect(async () => {
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        expect((await tmBootFacts(page)).email).toBe(cast.other);
      }).toPass({ timeout: 30_000 });

      // The other tab learns of the new user from the first, and restarts as that user.
      await expect
        .poll(async () => (await tmBootFacts(hidden!)).email, { timeout: 30_000 })
        .toBe(cast.other);
    });

    test('a tab whose session ended re-checks when it comes into view', async ({
      page,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await page.goto('/1');
      await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
      await tmExpireSession(page.context());

      await comeIntoViewUntil(page, sessionEndedDialog(page));

      await expect(sessionEndedDialog(page)).toHaveAccessibleName(text.sessionEnded);
      await expect(sessionEndedDialog(page)).toContainText(text.sessionEndedMessage);
    });
  });

  test("sign-out across three tabs: every tab shows the overlay while the BFF's logout runs, then the signed-out page", async ({
    page,
    context,
    lang,
    text,
    cast,
  }) => {
    const shell = SHELL_TEXT[lang];
    const { tabs, release } = await signOutTabs(page, context, cast.user);

    const menu = await openSessionMenu(page, lang);
    await menu.getByRole('menuitem', { name: shell.signOut }).click();

    // Every tab shows the overlay before the server has answered the logout.
    for (const tab of tabs) {
      await expect(tab.locator(ACTIVE_OVERLAY)).toContainText(shell.signingOut);
    }
    release();
    for (const tab of tabs) {
      await expect(tab.getByRole('heading', { level: 1, name: text.signedOut })).toBeVisible();
    }
  });

  test("sign-out across three tabs: the telemetry batch leaves before the BFF's logout", async ({
    page,
    context,
    lang,
    text,
    cast,
  }) => {
    const { release } = await signOutTabs(page, context, cast.user);
    // The order the sign-out's requests leave in, and the events the batches before the logout carry.
    const sent: string[] = [];
    const events: string[] = [];
    // The service worker carries these pages' requests: its own request is the one that leaves
    // for the server, while Playwright reports the page's side only once the worker answers it,
    // which for a batch answered after the logout comes after the logout's, and for a batch the
    // page's leaving cuts short may come with no body. So each request counts at whichever side
    // shows it first, a batch once by its body.
    const batches = new Set<string>();
    context.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('/api/client-telemetry')) {
        const body = request.postData();
        if (body === null || batches.has(body)) {
          return;
        }
        batches.add(body);
        if (!sent.includes('logout')) {
          sent.push('telemetry');
          events.push(...[...body.matchAll(/"(tm\.session\.[a-z-]+)"/g)].map((match) => match[1]!));
        }
      } else if (pathname === '/bff/logout' && !sent.includes('logout')) {
        sent.push('logout');
      }
    });
    const logout = context.waitForEvent(
      'request',
      (request) => new URL(request.url()).pathname === '/bff/logout',
    );

    const menu = await openSessionMenu(page, lang);
    await menu.getByRole('menuitem', { name: SHELL_TEXT[lang].signOut }).click();
    await logout;
    release();
    await expect(page.getByRole('heading', { level: 1, name: text.signedOut })).toBeVisible();

    // The batches, one per tenant, with the sign-out's own event among them, went first.
    expect(sent.at(-1)).toBe('logout');
    expect(sent.filter((request) => request === 'telemetry')).not.toEqual([]);
    expect(events).toContain('tm.session.signed-out');
  });

  test("sign-out across three tabs: the overlay shows in the click's frame @perf", async ({
    page,
    context,
    lang,
    cast,
  }) => {
    const shell = SHELL_TEXT[lang];
    const { release } = await signOutTabs(page, context, cast.user);

    const menu = await openSessionMenu(page, lang);
    await watchFrame(page, 'click', ACTIVE_OVERLAY);
    await menu.getByRole('menuitem', { name: shell.signOut }).click();

    expect(await shownFrame(page, 'the signing-out overlay')).toBe(1);
    release();
  });

  // --- Pending: a step-up save (spec 0031's details saves) ---
  test.fixme('a step-up save asks for the stronger sign-in and saves on return', async () => {});
  // --- Pending: the sign-out flows that need a save in another tab (spec 0031's details saves) ---
  test.fixme('sign-out across three tabs: a running save that succeeds signs out with no question', async () => {});
  test.fixme('sign-out across three tabs: a save that fails shows the confirm', async () => {});
  test.fixme('sign-out across three tabs: a dirty idle tab shows the confirm at once', async () => {});
  // --- Pending: signed out elsewhere needs the hub's sign-out message (spec 0025) ---
  test.fixme('signed out elsewhere: the sign-out reaches every tab', async () => {});
});
