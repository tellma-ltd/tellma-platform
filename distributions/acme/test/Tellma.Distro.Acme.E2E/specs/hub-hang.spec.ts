// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import {
  ACME_PERF_MULTIPLIER,
  type AcmeLanguage,
  type AcmeText,
  expect,
  test,
} from '../support/acme';
import { SHELL_TEXT, sessionButton } from '../support/shell';

// The hub never blocks navigation (spec 0025 §8.2, §15): while the leader's
// negotiate hangs, never answered, the tab moves between its pages through
// the router and reloads. A navigation that waited on the negotiate would
// never finish, so the functional flow needs no clock; its @perf twin holds
// each navigation to the time a page takes with no hub at all, with the CPU
// multiplier.

/** The path of tenant 1's negotiate. */
const NEGOTIATE = '/1/hub/negotiate';

/** The longest a navigation may take on a quiet machine, the route's chunk included. */
const NAVIGATION_MS = 2_000;

/**
 * Holds tenant 1's negotiate forever, then moves the tab through three
 * pages with the router and reloads it, each showing its heading while the
 * negotiate hangs.
 *
 * @param page - The test's tab.
 * @param user - The principal to sign in as.
 * @param text - The project language's texts.
 * @param lang - The project's language.
 * @returns Each navigation's name and how long it took to show its heading, in milliseconds.
 */
async function navigateWhileHung(
  page: Page,
  user: string,
  text: AcmeText,
  lang: AcmeLanguage,
): Promise<readonly (readonly [string, number])[]> {
  await signInAs(page, user);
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
    const took: (readonly [string, number])[] = [];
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
      took.push([`the navigation to ${path}`, Date.now() - startedAt]);
    }

    // --- A reload leaves at once, and the new document's leader hangs the same way ---
    const heldBefore = held.length;
    const startedAt = Date.now();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    took.push(['the reload', Date.now() - startedAt]);
    await expect.poll(() => held.length, { timeout: 30_000 }).toBeGreaterThan(heldBefore);
    return took;
  } finally {
    await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
    await page.context().unrouteAll({ behavior: 'ignoreErrors' });
  }
}

test.describe('hub hang', () => {
  test('a negotiate that never answers blocks no navigation', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    await navigateWhileHung(page, cast.user, text, lang);
  });

  test('a negotiate that never answers delays no navigation past 2 s @perf', async ({
    page,
    cast,
    text,
    lang,
  }) => {
    for (const [what, ms] of await navigateWhileHung(page, cast.user, text, lang)) {
      expect(ms, what).toBeLessThanOrEqual(NAVIGATION_MS * ACME_PERF_MULTIPLIER);
    }
  });
});
