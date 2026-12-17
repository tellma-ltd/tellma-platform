// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { settleRead } from '../support/search';

// A page chunk that fails to load (spec 0024 §4.4, §11): with no newer
// version, the page shows the offline view, and its Try again loads the
// page. Chromium today keeps a module that failed to load as failed until
// its document goes, so a retry that imported it again in place would fail
// at once; Try again loads the document again instead. The search page
// does the same for a part of its own a press loads, such as the Filters
// panels, in its rows' place, and keeps the view while the browser is
// offline.

/** The window with the mark the test sets before Try again. */
interface AcmeRetryWindow {
  /** Set on the document that showed the error; a document loaded since has none. */
  __acmeBeforeRetry?: boolean;
}

/** The JavaScript chunks the build emits, which the route aborts. */
const CHUNK = /\/chunk-[^/]+\.js$/;

test.describe('a chunk that fails to load', () => {
  // The worker would answer the chunks from its cache, past the page's
  // route: the failure needs it blocked.
  test.use({ serviceWorkers: 'block' });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('shows the offline view, whose Try again loads the page', async ({ page, text, cast }) => {
    await signInAs(page, cast.user);
    await page.goto('/1/customers');
    await expect(page.getByRole('heading', { level: 1, name: text.customers })).toBeVisible();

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
});
