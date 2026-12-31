// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Request, Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { ACME_TEXT, type AcmeLanguage, expect, test } from '../support/acme';
import { attentionButton, attentionPanel } from '../support/attention';
import {
  DASHBOARD,
  deleteDashboards,
  saveSalesOverview,
  tilesSettled,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { chooseLanguage } from '../support/reports';
import { restoreLanguage, storedLanguage } from '../support/shell';

// The recovery reload (spec 0024 §4.4): a script the service worker fails
// to answer while the browser is online, with no newer version to blame,
// is the signature of a Chromium bug in which the worker drops a cached
// script, and the app reloads the document once, which lands on a working
// page. The tab reloads at most once within a window: a second failure
// inside it shows the offline view, with no reload. The flow forces the
// signature behind a live worker that controls the page: it drops from the
// worker's caches the chunks the document has not loaded yet, and aborts the
// worker's own fetch of each, so the worker answers the page's request with
// a failure while its update check still reaches the server. A second
// flow loses the update service's own entry point with a page's chunks, as
// the bug can: the check then cannot ask the worker, and a probe past the
// worker finds the server in reach, so the document still reloads once. A
// third loses the code of one panel of a page that otherwise loaded, whose
// place would stay empty with nothing to say so. A fourth loses the bell's
// panel, which the app loads ahead of any press: that load's failure stays
// quiet, and the press that then finds no panel reloads the document once. A
// fifth loses the one chunk every report tile of a dashboard shares: the
// tiles fail together, and the document reloads once for all of them. A
// sixth loses every file a switch of the language needs, the code of its own
// message among them: the document reloads once, in the language picked.
// The real bug can strike these flows too, and take a script none of them
// dropped. The four that open a new document to lose a chunk therefore store
// the worker's scripts afresh first, in a form the bug cannot touch.

/** The window with the mark the test sets on a document. */
interface AcmeRecoveryWindow {
  /** Set on the document that saw the failure; a document loaded since has none. */
  __acmeBeforeRecovery?: boolean;
}

/** What the app keeps in the tab's session storage about its last recovery reload. */
interface AcmeRecoveryMark {
  /** When the reload started, in epoch milliseconds. */
  readonly at: number;
  /** Which script was lost. */
  readonly kind: string;
  /** Whether the reload's telemetry event was sent. */
  readonly sent?: boolean;
}

/** The path of a JavaScript chunk the build emits. */
const CHUNK = /^\/chunk-[^/]+\.js$/;

/** A new report's studio, whose layout comes from the worker's on-demand chunks. */
const STUDIO = '/1/reports/new?root=acme.Customer';

/** An event name only the update service's entry point holds, which finds its file. */
const UPDATES_MARKER = 'tm.sw.register-failed';

/**
 * Moves the app to an address through the router, as a link would, with no link to find.
 *
 * @param page - The page.
 * @param url - The address.
 */
async function navigateInApp(page: Page, url: string): Promise<void> {
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, url);
}

/**
 * Reads the tab's recovery mark.
 *
 * @param page - The page.
 * @returns The mark, or `null` with none.
 */
function recoveryMark(page: Page): Promise<AcmeRecoveryMark | null> {
  return page.evaluate(() => {
    const item = sessionStorage.getItem('tm.recovery');
    return item === null ? null : (JSON.parse(item) as AcmeRecoveryMark);
  });
}

/**
 * Drops from the worker's asset caches every chunk the document has not
 * loaded, so the worker fetches each again from the network when the page
 * asks for it.
 *
 * @param page - A page the worker controls.
 * @returns How many chunks were dropped.
 */
function dropUnloadedChunks(page: Page): Promise<number> {
  return page.evaluate(async (pattern) => {
    const chunk = new RegExp(pattern);
    const loaded = new Set(
      performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname),
    );
    let dropped = 0;
    for (const name of (await caches.keys()).filter((key) => key.includes(':assets:'))) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const path = new URL(request.url).pathname;
        if (chunk.test(path) && !loaded.has(path) && (await cache.delete(request))) {
          dropped++;
        }
      }
    }
    return dropped;
  }, CHUNK.source);
}

/**
 * Stores every script in the worker's asset caches afresh, without the
 * compiled code the browser keeps beside it. The browser's own bug loses only
 * a script that has some, so the next document loses the chunks a flow
 * drops and no other: a script the bug took first would use up the one
 * reload the flow is about.
 *
 * @param page - A page the worker controls.
 * @returns How many scripts were stored.
 */
function storeScriptsAfresh(page: Page): Promise<number> {
  return page.evaluate(async () => {
    let stored = 0;
    for (const name of (await caches.keys()).filter((key) => key.includes(':assets:'))) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const answer = new URL(request.url).pathname.endsWith('.js')
          ? await cache.match(request)
          : undefined;
        if (answer) {
          // A response made from the bytes: the cached one, put back as it is, may keep its compiled code.
          const { status, statusText, headers } = answer;
          const body = await answer.arrayBuffer();
          await cache.put(request, new Response(body, { status, statusText, headers }));
          stored++;
        }
      }
    }
    return stored;
  });
}

/** A class name only the studio's Definition panel holds, which finds its file. */
const DEFINITION_MARKER = 'tm-studio-definition__';

/** The compiled definition of the bell's panel, which marks the chunk that holds it. */
const BELL_MARKER = 'selectors:[["tm-bell-panel"]]';

/** The compiled definition of a report tile's body, which marks the chunk that holds it. */
const TILE_MARKER = 'selectors:[["tm-report-widget"]]';

/**
 * Drops from the worker's caches the chunks that hold a text.
 *
 * @param page - A page the worker controls.
 * @param marker - The text.
 * @returns How many were dropped.
 */
function dropChunksWith(page: Page, marker: string): Promise<number> {
  return page.evaluate(
    async ({ pattern, text }) => {
      const chunk = new RegExp(pattern);
      let dropped = 0;
      for (const name of (await caches.keys()).filter((key) => key.includes(':assets:'))) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          if (
            chunk.test(new URL(request.url).pathname) &&
            (await (await cache.match(request))?.text())?.includes(text) &&
            (await cache.delete(request))
          ) {
            dropped++;
          }
        }
      }
      return dropped;
    },
    { pattern: CHUNK.source, text: marker },
  );
}

/**
 * Drops from the worker's caches every on-demand chunk and the update
 * service's entry point, which a new document then asks the worker for.
 *
 * @param page - A page the worker controls.
 * @returns The paths of the on-demand chunks, and of the update entry points, that were dropped.
 */
function dropStudioAndUpdates(page: Page): Promise<{ onDemand: string[]; updates: string[] }> {
  return page.evaluate(
    async ({ pattern, marker }) => {
      const chunk = new RegExp(pattern);
      const dropped: { onDemand: string[]; updates: string[] } = { onDemand: [], updates: [] };
      for (const name of (await caches.keys()).filter((key) => key.includes(':assets:'))) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const path = new URL(request.url).pathname;
          if (!chunk.test(path)) {
            continue;
          }
          // The on-demand group's chunks all go; of the shell's, only the one with the marker.
          const kind = name.includes(':assets:on-demand:')
            ? 'onDemand'
            : (await (await cache.match(request))?.text())?.includes(marker)
              ? 'updates'
              : null;
          if (kind !== null && (await cache.delete(request))) {
            dropped[kind].push(path);
          }
        }
      }
      return dropped;
    },
    { pattern: CHUNK.source, marker: UPDATES_MARKER },
  );
}

test.describe('the recovery reload', () => {
  test.afterEach(async ({ page }) => {
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test("reloads once when a page's chunk is lost behind the worker, landing on a working page; a second loss inside the window shows the offline view", async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1/customers');
    // A document the worker controls from its start, whose own lazy chunks have landed.
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    expect(await recoveryMark(page)).toBeNull();

    // --- The worker's fetch of each dropped chunk fails with ERR_ABORTED until a new document starts ---
    let failing = true;
    const aborted: string[] = [];
    await page.context().route(
      (url) => CHUNK.test(url.pathname),
      (route: Route) => {
        if (!failing) {
          return route.fallback();
        }
        aborted.push(route.request().url());
        return route.abort('aborted');
      },
    );
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        failing = false;
      }
    });
    expect(await dropUnloadedChunks(page)).toBeGreaterThan(0);
    // A mark on this document, which a new document does not carry.
    await page.evaluate(() => ((window as AcmeRecoveryWindow).__acmeBeforeRecovery = true));
    await navigateInApp(page, '/1');

    // --- One reload, which lands on the home, with no error view ---
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(page.locator('tm-route-error')).toHaveCount(0);
    expect(aborted.length).toBeGreaterThan(0);
    expect(
      await page.evaluate(() => (window as AcmeRecoveryWindow).__acmeBeforeRecovery),
    ).toBeUndefined();
    // The landed document reported the reload.
    await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'route', sent: true });
    await page.waitForLoadState('networkidle');

    // --- A second loss inside the window: the offline view, in this document ---
    failing = true;
    aborted.length = 0;
    expect(await dropUnloadedChunks(page)).toBeGreaterThan(0);
    await page.evaluate(() => ((window as AcmeRecoveryWindow).__acmeBeforeRecovery = true));
    await navigateInApp(page, '/1/customers');
    // The worker found no newer version to blame: the view is offline's, with Try again.
    const error = page.locator('tm-route-error');
    await expect(error).toBeVisible();
    await expect(error.getByRole('button')).toHaveCount(1);
    expect(aborted.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as AcmeRecoveryWindow).__acmeBeforeRecovery)).toBe(
      true,
    );
  });

  test('reloads once when the files of the language the user picks are lost behind the worker, and lands in that language', async ({
    page,
    text,
    lang,
    cast,
  }) => {
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await signInAs(page, cast.user);
    const language = await storedLanguage(page.context());
    await holdUserWrites(page.context());
    try {
      await warmUp(page, '/1/customers');
      await page.goto('/1/customers');
      await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
      expect(await recoveryMark(page)).toBeNull();

      // --- The worker's fetch of each dropped chunk fails until a new document starts ---
      let documents = 0;
      const aborted: string[] = [];
      await page.context().route(
        (url) => CHUNK.test(url.pathname),
        (route: Route) => {
          if (documents > 0) {
            return route.fallback();
          }
          aborted.push(route.request().url());
          return route.abort('aborted');
        },
      );
      page.on('request', (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          documents++;
        }
      });
      expect(await dropUnloadedChunks(page)).toBeGreaterThan(0);
      await chooseLanguage(page, lang, other);

      // --- One reload, on the same page in the language picked, and no message ---
      await expect(page.locator('html')).toHaveAttribute('lang', other, { timeout: 20_000 });
      await expect(
        page.getByRole('heading', { level: 1, name: ACME_TEXT[other].customers }),
      ).toBeVisible({ timeout: 20_000 });
      expect(aborted.length).toBeGreaterThan(0);
      expect(documents).toBe(1);
      await expect(page).toHaveURL('/1/customers');
      await expect(page.locator('.tm-toast')).toHaveCount(0);
      await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'lazy', sent: true });
    } finally {
      await releaseUserWrites(page);
      await restoreLanguage(page.context(), language);
    }
  });

  test("reloads once when the update service's entry point is lost with a page's chunks, while a probe past the worker reaches the server", async ({
    page,
    cast,
  }, testInfo) => {
    await signInAs(page, cast.admin);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');
    // The studio once, so the device has seen its chunks; then a new document of it, below.
    await page.goto(STUDIO);
    const picker = page.locator('tm-path-picker li[role="treeitem"]');
    await expect(picker.first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await recoveryMark(page)).toBeNull();

    // --- The worker's fetch of each dropped chunk fails with ERR_ABORTED until the reload starts ---
    let failing = true;
    const aborted: string[] = [];
    await page.context().route(
      (url) => CHUNK.test(url.pathname),
      (route: Route) => {
        if (!failing) {
          return route.fallback();
        }
        aborted.push(new URL(route.request().url()).pathname);
        return route.abort('aborted');
      },
    );
    expect(await storeScriptsAfresh(page)).toBeGreaterThan(0);
    const dropped = await dropStudioAndUpdates(page);
    expect(dropped.onDemand.length).toBeGreaterThan(0);
    expect(dropped.updates).toHaveLength(1);
    // The studio's own document is the first navigation; the reload is the second.
    let navigations = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        navigations++;
        failing = navigations < 2;
      }
    });
    // --- How each lost file was asked for: by the page or by the worker, and what answered ---
    const lost = new Set([...dropped.onDemand, ...dropped.updates]);
    const answers: string[] = [];
    const record = (request: Request, answer: string) => {
      const path = new URL(request.url()).pathname;
      if (lost.has(path)) {
        answers.push(
          `${navigations} ${request.serviceWorker() ? 'worker' : 'page'} ${path}: ${answer}`,
        );
      }
    };
    page.context().on('response', (response) => {
      record(
        response.request(),
        `${response.status()}${response.fromServiceWorker() ? ' from the worker' : ''}`,
      );
    });
    page.context().on('requestfailed', (request) => {
      record(request, request.failure()?.errorText ?? 'failed');
    });
    try {
      await page.goto(STUDIO, { waitUntil: 'commit' });

      // --- One reload, which lands on the studio, its picker drawn ---
      await expect(picker.first()).toBeVisible();
      expect(navigations).toBe(2);
      // This reload depends on two losses, named rather than counted, since the page may ask for a lost file
      // more than once: the update service's entry point, and a chunk of the page. Which on-demand chunks
      // the page asks for is its own affair.
      expect(aborted).toContain(dropped.updates[0]);
      expect(aborted.filter((path) => dropped.onDemand.includes(path))).not.toHaveLength(0);
      await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'lazy', sent: true });
    } finally {
      // Whichever expectation failed, the report then tells which files were lost and which were asked for.
      await testInfo.attach('lost-chunks', {
        body: JSON.stringify({ aborted, dropped, navigations, answers }, null, 1),
        contentType: 'text/plain',
      });
    }
  });

  test('reloads once when the code of one panel is lost on a page that loaded, whose place would stay empty', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    await warmUp(page, '/1');
    // The studio once, so the device has seen its chunks; then a new document of it, below.
    await page.goto(STUDIO);
    const panel = page.locator('tm-studio-definition [data-section="general"]');
    await expect(panel).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await recoveryMark(page)).toBeNull();

    // --- The worker's fetch of the panel's chunk fails with ERR_ABORTED until the reload starts ---
    let failing = true;
    const aborted: string[] = [];
    await page.context().route(
      (url) => CHUNK.test(url.pathname),
      (route: Route) => {
        if (!failing) {
          return route.fallback();
        }
        aborted.push(route.request().url());
        return route.abort('aborted');
      },
    );
    expect(await storeScriptsAfresh(page)).toBeGreaterThan(0);
    expect(await dropChunksWith(page, DEFINITION_MARKER)).toBe(1);
    // The studio's own document is the first navigation; the reload is the second.
    let navigations = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        navigations++;
        failing = navigations < 2;
      }
    });
    await page.goto(STUDIO, { waitUntil: 'commit' });

    // --- One reload, which lands on the studio with its panel: two documents in turn, on a busy machine a while ---
    await expect(panel).toBeVisible({ timeout: 15_000 });
    expect(navigations).toBe(2);
    expect(aborted.length).toBeGreaterThan(0);
    await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'lazy', sent: true });
  });

  test("reloads once when the bell is pressed after its panel's code was lost, and never for the load ahead of the press", async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1/customers');
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await recoveryMark(page)).toBeNull();

    // --- The worker's fetch of the panel's chunk fails with ERR_ABORTED until the reload starts ---
    let failing = true;
    const aborted: string[] = [];
    await page.context().route(
      (url) => CHUNK.test(url.pathname),
      (route: Route) => {
        if (!failing) {
          return route.fallback();
        }
        aborted.push(route.request().url());
        return route.abort('aborted');
      },
    );
    expect(await storeScriptsAfresh(page)).toBeGreaterThan(0);
    expect(await dropChunksWith(page, BELL_MARKER)).toBe(1);
    // A document of its own, which loads the panel's chunk ahead of any press: it fails, and nothing says so.
    let navigations = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        navigations++;
        failing = navigations < 2;
      }
    });
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    await expect.poll(() => aborted.length, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(page.locator('.tm-toast')).toHaveCount(0);
    expect(navigations).toBe(1);

    // --- The press: one reload, after which the bell opens ---
    // The new document is awaited, not the request for it: until it lands, a read of the mark runs
    // in the old document and fails when the reload replaces that.
    const reloaded = page.waitForEvent('domcontentloaded', { timeout: 15_000 });
    await attentionButton(page, 'bell').click();
    await reloaded;
    expect(navigations).toBe(2);
    await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'lazy', sent: true });
    await attentionButton(page, 'bell').click();
    await expect(attentionPanel(page, 'bell')).toBeVisible();
    expect(navigations).toBe(2);
  });

  test('reloads once when the chunk every report tile of a dashboard shares is lost, and shows its reports', async ({
    page,
    cast,
  }) => {
    const client = await openTenant(page, cast.admin);
    const saved = await saveSalesOverview(page, client);
    try {
      // The dashboard once, so the device has seen its chunks; then a new document of it, below.
      const url = `/1/dashboards/${saved.id}?p.Year=2024`;
      await page.goto(url);
      await tilesSettled(page);
      await page.waitForLoadState('networkidle');
      expect(await recoveryMark(page)).toBeNull();

      // --- The worker's fetch of the tiles' chunk fails with ERR_ABORTED until the reload starts ---
      let failing = true;
      const aborted: string[] = [];
      await page.context().route(
        (address) => CHUNK.test(address.pathname),
        (route: Route) => {
          if (!failing) {
            return route.fallback();
          }
          aborted.push(route.request().url());
          return route.abort('aborted');
        },
      );
      expect(await storeScriptsAfresh(page)).toBeGreaterThan(0);
      expect(await dropChunksWith(page, TILE_MARKER)).toBe(1);
      // The dashboard's own document is the first navigation; the reload is the second.
      let navigations = 0;
      page.on('request', (request) => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
          navigations++;
          failing = navigations < 2;
        }
      });
      await page.goto(url, { waitUntil: 'commit' });

      // --- One reload for the two report tiles, which lands on the dashboard with its reports ---
      await expect.poll(() => navigations, { timeout: 20_000 }).toBe(2);
      await tilesSettled(page);
      await expect(page.locator(`${DASHBOARD.tile} tm-report-widget`)).toHaveCount(2);
      await expect(page.locator('tm-route-error')).toHaveCount(0);
      expect(navigations).toBe(2);
      expect(aborted.length).toBeGreaterThan(0);
      await expect.poll(() => recoveryMark(page)).toMatchObject({ kind: 'lazy', sent: true });
    } finally {
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
      await deleteDashboards(page, client, [saved.id]);
    }
  });
});
