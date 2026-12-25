// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  expectNoAxeViolations,
  signInAs,
  tmBootFacts,
  tmBootRecord,
  tmIsServerPath,
  tmSignInToIdentityAs,
  warmUp,
} from '@tellma/core-testing/e2e';

import {
  blockServiceWorker,
  expect,
  expireInApp,
  firstPaint,
  recordFirstPaint,
  removeWebLocks,
  sessionEndedDialog,
  test,
} from '../support/acme';
import { SHELL_TEXT } from '../support/shell';

// The launch flows (spec 0024 §13, spec 0027 §13): where a cold launch
// lands, the picker's grouping and its Connect, deep links and
// their fragments across a sign-in, the warm launch, the theme before the
// first paint, the boot page, and the signed-out page with no request.

/** How long the launch page is watched for a worker it must not install, in milliseconds. */
const WORKER_WAIT_MS = 2_000;

test.describe('launch', () => {
  // --- Cold launches ---
  test.describe('cold', () => {
    // A cold launch is the first load on a device, before any worker is installed, and the
    // worker's install would hold the launch's next lazy chunk. None of these tests is about the
    // worker.
    blockServiceWorker();

    test('a cold launch of a user with one live tenant lands in that tenant', async ({
      page,
      text,
      cast,
    }) => {
      await tmSignInToIdentityAs(page.context(), cast.user);

      await page.goto('/');

      await expect(page).toHaveURL('/1');
      await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
      expect((await tmBootFacts(page)).cold).toBe(true);
    });

    test("a cold launch fetches its own language's font before the app runs, and no other's before the first paint @cross-engine", async ({
      page,
      text,
      lang,
    }) => {
      const arabic = /\/noto-sans-arabic-/;
      const fonts: string[] = [];
      page.on('request', (request) => {
        if (request.resourceType() === 'font') {
          fonts.push(new URL(request.url()).pathname);
        }
      });
      // The app cannot start before its main bundle arrives, so no text of its own asks for a font.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(/\/main-\w+\.js$/, async (route) => {
        await held;
        await route.continue();
      });

      await page.goto('/signed-out', { waitUntil: 'commit' });
      await expect.poll(() => fonts.some((font) => font.includes('/noto-sans-latin-'))).toBe(true);
      if (lang === 'ar') {
        await expect.poll(() => fonts.some((font) => arabic.test(font))).toBe(true);
      }
      release();

      await expect(page.getByRole('heading', { level: 1, name: text.signedOut })).toBeVisible();
      // The browser records the paint once it has presented the frame, which may come after the text is there.
      const firstPaint = (): Promise<number> =>
        page.evaluate(
          () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
        );
      await expect.poll(firstPaint).toBeGreaterThan(0);
      const early = await page.evaluate(
        (paint) => {
          return (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
            .filter((entry) => entry.startTime < paint && entry.name.endsWith('.woff2'))
            .map((entry) => new URL(entry.name).pathname);
        },
        await firstPaint(),
      );
      expect(early.filter((font) => /-mono-/.test(font))).toEqual([]);
      expect(early.some((font) => arabic.test(font))).toBe(lang === 'ar');
    });

    test('a cold launch of a user with two live tenants lands on the picker, and Connect enters one', async ({
      page,
      text,
      lang,
      cast,
    }) => {
      await signInAs(page, cast.user);
      // The user's memberships, with the sandbox made a second live tenant.
      await page.context().route(
        (url) => url.pathname === '/bff/user',
        async (route) => {
          const response = await route.fetch();
          const user = (await response.json()) as {
            tenants: { category: string; liveTenantId: number | null }[];
          };
          const tenants = user.tenants.map((tenant) => ({
            ...tenant,
            category: 'Live',
            liveTenantId: null,
          }));
          await route.fulfill({ response, json: { ...user, tenants } });
        },
      );

      await page.goto('/');

      await expect(page).toHaveURL('/tenants');
      await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Acme', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Acme Sandbox' })).toBeVisible();

      // Connect enters the tenant, its shell named by it.
      await page
        .getByRole('link', { name: SHELL_TEXT[lang].connectTo('Acme'), exact: true })
        .click();
      await expect(page).toHaveURL('/1');
      await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toHaveText('Acme');
      // The picker revalidates the memberships after its first render, so a request can still be
      // in the handler here; it finishes before the context closes, or its response is disposed.
      await page.context().unrouteAll({ behavior: 'wait' });
    });

    test('the picker groups the sandbox under its live tenant, and Connect enters it with its marker', async ({
      page,
      text,
      lang,
      cast,
    }) => {
      await signInAs(page, cast.user);

      await page.goto('/tenants');

      await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
      const sandbox = page.getByRole('link', {
        name: SHELL_TEXT[lang].connectTo('Acme Sandbox'),
        exact: true,
      });
      // The sandbox's row follows its live tenant's, its name indented in the reading direction.
      const rows = page.locator('.tm-tenant-picker__row');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(1)).toHaveClass(/tm-tenant-picker__row--nested/);
      const names = page.locator('.tm-tenant-picker__name');
      await expect(names).toHaveText(['Acme', 'Acme Sandbox']);
      const [liveName, sandboxName] = [
        (await names.nth(0).boundingBox())!,
        (await names.nth(1).boundingBox())!,
      ];
      const rtl = (await page.evaluate(() => document.documentElement.dir)) === 'rtl';
      if (rtl) {
        expect(sandboxName.x + sandboxName.width).toBeLessThan(liveName.x + liveName.width);
      } else {
        expect(sandboxName.x).toBeGreaterThan(liveName.x);
      }

      await sandbox.click();
      await expect(page).toHaveURL('/2');
      await expect(
        page.locator('tm-app-bar .tm-app-bar__marker[data-tm-marker="sandbox"]'),
      ).toBeVisible();
    });

    test('a cold launch of a user with no live tenant lands on the picker', async ({
      page,
      cast,
    }) => {
      await tmSignInToIdentityAs(page.context(), cast.sandbox);

      await page.goto('/');

      await expect(page).toHaveURL('/tenants');
      await expect(page.getByRole('link', { name: 'Acme Sandbox' })).toBeVisible();
    });

    test('a cold deep link opens its page', async ({ page, text, cast }) => {
      await signInAs(page, cast.user);

      await page.goto('/1/customers');

      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
      await expect(page).toHaveURL('/1/customers');
      expect((await tmBootFacts(page)).cold).toBe(true);
    });

    // --- Fragments across a sign-in ---
    test('a signed-out drill-through link keeps its fragment across the sign-in', async ({
      page,
      text,
      cast,
    }) => {
      await tmSignInToIdentityAs(page.context(), cast.user);

      await page.goto('/1/list/customers#d=eyJmIjoiQ29kZSBlcSAnQzEnIn0');

      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
      await expect(page).toHaveURL('/1/list/customers#d=eyJmIjoiQ29kZSBlcSAnQzEnIn0');
      expect((await tmBootFacts(page)).email).toBe(cast.user);
    });

    test('a search page keeps its filter fragment across a sign-in at a cold launch', async ({
      page,
      text,
      cast,
    }) => {
      await tmSignInToIdentityAs(page.context(), cast.user);

      await page.goto('/1/customers#d=eyJmaWx0ZXIiOiJOYW1lIGNvbnRhaW5zICdhY21lJyJ9');

      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
      await expect(page).toHaveURL('/1/customers#d=eyJmaWx0ZXIiOiJOYW1lIGNvbnRhaW5zICdhY21lJyJ9');
    });
  });

  // --- A fragment across a sign-in after an in-app expiry ---
  test.describe('in-app expiry', () => {
    // The worker's install would hold the session flows' lazy chunk. This test is not about the
    // worker.
    blockServiceWorker();

    test('a search page keeps its filter fragment across the sign-in after an in-app expiry', async ({
      page,
      text,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await page.goto('/1/customers#d=eyJmaWx0ZXIiOiJOYW1lIGNvbnRhaW5zICdhY21lJyJ9');
      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();

      await expireInApp(page);
      await sessionEndedDialog(page).getByRole('button', { name: text.signIn }).click();

      await expect(page).toHaveURL('/1/customers#d=eyJmaWx0ZXIiOiJOYW1lIGNvbnRhaW5zICdhY21lJyJ9');
      await expect(sessionEndedDialog(page)).toHaveCount(0);
      expect((await tmBootFacts(page)).state).toBe('run');
    });
  });

  // Outside the group above, whose tests block the worker.
  test("a cold launch at / installs the worker only once the tenant's page has rendered", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The user's memberships, unread until released: the launch page at / waits for them.
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.context().route(
      (url) => url.pathname === '/bff/user',
      async (route) => {
        await released;
        await route.fallback();
      },
    );
    const registered = (): Promise<boolean> =>
      page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/')) !== undefined);

    // The idle work of the launch page itself has run, and the worker's would have by the wait's end.
    const idle = page.waitForRequest((request) => request.url().endsWith('/api/distribution-info'));
    await page.goto('/');
    await expect(page.locator('tm-launch-redirect')).toBeVisible();
    await idle;
    await page.waitForTimeout(WORKER_WAIT_MS);
    expect(await registered()).toBe(false);

    // The memberships arrive; the tenant's page renders, and the worker follows.
    release();
    await expect(page).toHaveURL('/1');
    await expect.poll(registered).toBe(true);
    // A read released late may still be in the handler; it finishes before the context closes.
    await page.context().unrouteAll({ behavior: 'wait' });
  });

  // --- Warm launches ---
  test('a warm launch runs from the device and returns to the last tenant', async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1/customers');

    await page.goto('/');

    await expect(page).toHaveURL('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    const facts = await tmBootFacts(page);
    expect(facts.cold).toBe(false);
    expect(facts.auto).toBe(1);
  });

  test('the theme is in place before the first paint', async ({ page, cast }) => {
    await recordFirstPaint(page.context());
    await signInAs(page, cast.user);
    await warmUp(page, '/1');

    // A dark device on a cold boot record, then the user's own light choice on a warm one.
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => localStorage.removeItem('tm.boot'));
    await page.reload();
    expect((await firstPaint(page)).theme).toBe('dark');

    await expect.poll(async () => (await tmBootRecord(page))?.sub ?? null).not.toBeNull();
    await page.evaluate(() => {
      const record = JSON.parse(localStorage.getItem('tm.boot') ?? '{}') as Record<string, unknown>;
      localStorage.setItem('tm.boot', JSON.stringify({ ...record, theme: 'light' }));
    });
    await page.reload();
    expect((await firstPaint(page)).theme).toBe('light');
  });

  // --- The boot page and the signed-out page ---
  test('a browser without Web Locks gets the boot page, which is accessible', async ({ page }) => {
    await removeWebLocks(page.context());

    await page.goto('/1');

    const main = page.locator('main.tm-boot-page');
    await expect(main).toBeVisible();
    await expect(main.getByRole('heading', { level: 1 })).toBeFocused();
    await expect(main.getByRole('button')).toBeVisible();
    expect((await tmBootFacts(page)).state).toBe('page');
    await expectNoAxeViolations(page);
  });

  test('the signed-out page renders from the Core chunk and the string packs, with no server request', async ({
    page,
    text,
    lang,
  }) => {
    const server: string[] = [];
    const metadata: string[] = [];
    page.context().on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (tmIsServerPath(pathname)) {
        server.push(pathname);
      } else if (pathname.startsWith('/tm-metadata/')) {
        metadata.push(pathname);
      }
    });

    await page.goto('/signed-out');

    await expect(page.getByRole('heading', { level: 1, name: text.signedOut })).toBeVisible();
    await expect(page.getByRole('button', { name: text.signIn })).toBeVisible();
    await expectNoAxeViolations(page);
    expect(server).toEqual([]);
    // The Core chunk's metadata and the string packs of the page's language and English, nothing
    // else. The Contracts chunk, which the HTTP layer keeps, loads at idle after the page renders.
    const packs = [...new Set(['en', lang])].map((code) => `strings-${code}`);
    const chunks = metadata
      .map((path) => /^\/tm-metadata\/([a-z]+(?:-[a-z]+)?)-/.exec(path)?.[1])
      .filter((chunk) => chunk !== 'contracts');
    expect([...new Set(chunks)].sort()).toEqual(['core', ...packs].sort());
  });
});
