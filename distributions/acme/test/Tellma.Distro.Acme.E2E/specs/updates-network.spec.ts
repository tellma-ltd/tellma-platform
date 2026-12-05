// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  goOffline,
  holdNetwork,
  signInAs,
  tmIsServerPath,
  tmProblemResponse,
  warmUp,
} from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  ATTENTION_TEXT,
  OFFLINE_BANNER_MS,
  bannerBar,
  hubEvents,
  serveNewerVersion,
} from '../support/attention';

// The updates and network flows (spec 0024 §13). The hung request is the
// foundation's own. The update banner shows when the worker finds a newer
// version, also in an old tab whose only calls are background syncs, once
// a sync is refused as outdated by a newer server; the offline banner
// shows while the device is offline (spec 0028 §9). The 412 flows of a
// page's own read wait for a page read to answer with 412.

/** The build a newer server reports: above every released version. */
const NEWER_BUILD = '999.0.0+0000000';

test.describe('updates and network', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/tenants');
    await warmUp(page, '/1');
  });

  test('a hung request does not block navigation', async ({ page, text }) => {
    await page.goto('/tenants');
    await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
    const hold = await holdNetwork(page);

    // Every server request from here on hangs; the warm app still moves between pages.
    await page.getByRole('link', { name: 'Acme', exact: true }).click();

    await expect(page).toHaveURL('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();
    await hold.release();
  });

  // --- Pending: the 412 flows of a page's own read (spec 0024 §5.6, spec 0026 §7), whose pages and dialogs exist; no item owns their flows yet ---
  const outdatedRead = {
    annotation: {
      type: 'fixme',
      description:
        "Waits for the flows of a page's own read refused as outdated, and the dialogs it opens.",
    },
  };
  test.fixme(
    'a page read answered 412 with a newer server build offers the update',
    outdatedRead,
    async () => {},
  );
  test.fixme(
    'a page read answered 412 with an older server build reloads into the server build',
    outdatedRead,
    async () => {},
  );
  test.fixme(
    'a 412 whose update download is blocked shows the download failure, then Reload anyway',
    outdatedRead,
    async () => {},
  );

  test('the update banner shows when the worker finds a new version, and its dismiss closes it', async ({
    page,
    lang,
  }) => {
    await serveNewerVersion(page.context());
    await page.goto('/1');
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveAttribute('data-tone', 'info');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(ATTENTION_TEXT[lang].update);
    await bar.locator('.tm-banner-bar__dismiss').click();
    await expect(bar).toHaveCount(0);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('an old tab whose background client sync answers 412 after a deployment shows the update banner', async ({
    page,
    text,
    lang,
  }) => {
    // The tenant-wide change syncs after a jitter of up to 10 s, then the worker downloads the update.
    test.setTimeout(120_000);
    const hub = await hubEvents(page);
    // The deployment is not out yet: the worker's check at launch finds nothing newer.
    const deployment = await serveNewerVersion(page.context(), false);
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(bannerBar(page)).toHaveCount(0);

    // --- The deployment: a newer server refuses the old tab's calls, and the worker's manifest is newer ---
    let refusedSyncs = 0;
    await page.context().route(
      (url) => tmIsServerPath(url.pathname) && !url.pathname.includes('/hub'),
      async (route) => {
        deployment.publish();
        if (new URL(route.request().url()).pathname === '/1/api/web/client/sync') {
          refusedSyncs++;
        }
        await route.fulfill(
          tmProblemResponse({
            status: 412,
            code: 'client-outdated',
            headers: { 'Tellma-Build': NEWER_BUILD },
          }),
        );
      },
    );

    // --- The tenant's settings change, so the old tab syncs in the background: the banner follows ---
    await hub.send('cache.changed', { tag: 'tenant' });
    await expect
      .poll(() => refusedSyncs, { message: 'the background sync was refused', timeout: 30_000 })
      .toBeGreaterThan(0);
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: 30_000 });
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(ATTENTION_TEXT[lang].update);
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the offline banner shows while the device is offline, and closes once it is back', async ({
    page,
    text,
    lang,
  }) => {
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    const online = await goOffline(page);
    const bar = bannerBar(page);
    await expect(bar).toBeVisible({ timeout: OFFLINE_BANNER_MS + 10_000 });
    await expect(bar).toHaveAttribute('data-tone', 'error');
    await expect(bar.locator('.tm-banner-bar__message')).toContainText(
      ATTENTION_TEXT[lang].offline,
    );
    await online();
    await expect(bar).toHaveCount(0, { timeout: 30_000 });
  });
});
