// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { ACME_PERF_MULTIPLIER, expect, test } from '../support/acme';
import { SHELL_TEXT, sessionButton } from '../support/shell';

// The hub never blocks navigation (spec 0025 §8.2, §15): while the leader's
// negotiate hangs, never answered, the tab moves between its pages through
// the router and reloads, each in the time a page takes with no hub at all.
// The navigations that wait on nothing but their own chunks take the CPU
// multiplier; a navigation that waited on the negotiate would never finish.

/** The path of tenant 1's negotiate. */
const NEGOTIATE = '/1/hub/negotiate';

/** The longest a navigation may take on a quiet machine, the route's chunk included. */
const NAVIGATION_MS = 2_000;

test.describe('hub hang', () => {
  test('a negotiate that never answers delays no navigation', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const held: Route[] = [];
    await page.context().route(
      (url) => url.pathname === NEGOTIATE,
      (route) => {
        held.push(route);
      },
    );
    try {
      // --- The leader starts its connection once the launch is idle; its negotiate hangs ---
      await page.goto('/1');
      await expect(sessionButton(page, lang)).toBeVisible();
      await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(0);

      // --- Each in-app navigation shows its page while the negotiate hangs ---
      const pages: readonly (readonly [string, string | RegExp])[] = [
        ['/1/customers', text.customers],
        ['/1/credit-review', SHELL_TEXT[lang].creditReview],
        ['/1', text.home],
      ];
      for (const [path, heading] of pages) {
        const startedAt = Date.now();
        await page.evaluate((path) => {
          history.pushState(null, '', path);
          dispatchEvent(new PopStateEvent('popstate', { state: null }));
        }, path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        expect(Date.now() - startedAt, `the navigation to ${path}`).toBeLessThanOrEqual(
          NAVIGATION_MS * ACME_PERF_MULTIPLIER,
        );
      }

      // --- A reload leaves at once, and the new document's leader hangs the same way ---
      const heldBefore = held.length;
      const startedAt = Date.now();
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
      expect(Date.now() - startedAt, 'the reload').toBeLessThanOrEqual(
        NAVIGATION_MS * ACME_PERF_MULTIPLIER,
      );
      await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(heldBefore);
    } finally {
      await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
});
