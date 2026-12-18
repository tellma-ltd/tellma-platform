// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The recovery reload (spec 0024 §4.4): a script that fails with ERR_ABORTED
// while the browser is online, with no newer version to blame, is the
// signature of a Chromium bug in which the service worker drops a cached
// script, and the app reloads the document once, which lands on a working
// page. The tab reloads at most once within a window: a second failure
// inside it shows the offline view, with no reload. The flow forces the
// signature itself, with the worker blocked so the page's route sees each
// chunk.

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

/** The JavaScript chunks the build emits, which the route aborts. */
const CHUNK = /\/chunk-[^/]+\.js$/;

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

test.describe('the recovery reload', () => {
  // The worker would answer the chunks from its cache, past the page's route: the failure needs it blocked.
  test.use({ serviceWorkers: 'block' });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test("reloads once when a page's chunk is lost, landing on a working page; a second loss inside the window shows the offline view", async ({
    page,
    text,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();
    // The page's own lazy chunks have landed, so the failures below are the navigation's alone.
    await page.waitForLoadState('networkidle');
    expect(await recoveryMark(page)).toBeNull();

    // --- The home's chunks fail with ERR_ABORTED until a new document starts ---
    let failing = true;
    const aborted: string[] = [];
    await page.route(CHUNK, (route: Route) => {
      if (!failing) {
        return route.fallback();
      }
      aborted.push(route.request().url());
      return route.abort('aborted');
    });
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        failing = false;
      }
    });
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
    await page.evaluate(() => ((window as AcmeRecoveryWindow).__acmeBeforeRecovery = true));
    await navigateInApp(page, '/1/customers');
    // With the worker blocked there is no newer version to blame: the view is offline's, with Try again.
    const error = page.locator('tm-route-error');
    await expect(error).toBeVisible();
    await expect(error.getByRole('button')).toHaveCount(1);
    expect(aborted.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as AcmeRecoveryWindow).__acmeBeforeRecovery)).toBe(
      true,
    );
  });
});
