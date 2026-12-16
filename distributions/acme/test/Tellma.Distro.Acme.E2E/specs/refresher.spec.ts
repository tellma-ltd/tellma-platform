// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { recordAborts, recordedFetches } from '../support/entity';
import { sessionButton } from '../support/shell';

// The cache refresher's syncs are background reads that belong to their
// tenant (spec 0025 §5.3, §15): a tab that leaves the tenant while the
// tenant's sync is still on its way aborts it, and the place the tab went to
// shows without waiting for it. The sync is held unanswered, so it is still
// on its way when the tab leaves.

/** The path of tenant 1's sync. */
const SYNC = '/1/api/web/client/sync';

test.describe('cache refresher', () => {
  test("leaving a tenant aborts the tenant's sync", async ({ page, cast, text, lang }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await recordAborts(page.context(), '/client/sync');
    const held: Route[] = [];
    await page.context().route(
      (url) => url.pathname === SYNC,
      (route) => {
        held.push(route);
      },
    );
    try {
      // --- A warm launch: the chrome shows, and the launch's sync waits on the server ---
      await page.goto('/1');
      await expect(sessionButton(page, lang)).toBeVisible();
      const syncs = async (): Promise<readonly boolean[]> =>
        (await recordedFetches(page))
          .filter((fetch) => fetch.path === SYNC)
          .map((fetch) => fetch.aborted);
      // The record is this document's own, and its sync goes out a moment after
      // the chrome shows; a count of held routes is no sign of it, since the
      // warm-up's document may have sent a sync the route held before this
      // launch replaced it. So the read polls until this document's sync is out.
      await expect.poll(syncs).toContain(false);

      // --- The tab leaves the tenant for the tenant picker, through the router ---
      await page.evaluate(() => {
        history.pushState(null, '', '/tenants');
        dispatchEvent(new PopStateEvent('popstate', { state: null }));
      });
      await expect(page.getByRole('heading', { level: 1, name: text.chooseTenant })).toBeVisible();

      // --- The app aborted every sync of the tenant it left ---
      await expect.poll(syncs).not.toContain(false);
    } finally {
      await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
});
