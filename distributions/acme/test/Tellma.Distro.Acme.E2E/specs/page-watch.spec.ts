// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, tmWatchPage, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeTestOutcome, expect, readPageReport, test } from '../support/acme';
import { releaseUserWrites } from '../support/entity';
import { closeHeld } from '../support/shell';

// The page watch, whose report the suite's fixture prints for a failed test:
// on a page stuck on its boot script the report still comes back within its
// bounds and names the document's state and the held request, and on a warm
// app it lists none of the requests the service worker answered as
// unanswered. The report a hook reads before it leaves and closes the page
// holds the live app's document, store and worker, and is the one the
// fixture prints; a report read only after the page closed says so at once.
// The hooks that leave and close a flow's page read it first when the test
// has failed, and only then.

/** The longest a report may take: four reads capped at 5 s each, and the 2 s telemetry wait. */
const REPORT_BOUND_MS = 25_000;

/**
 * The report's lines under one of its headings, up to the next heading.
 *
 * @param report - The report.
 * @param heading - The heading's start, such as `Unanswered requests`.
 * @returns The section's lines, without the heading.
 */
function section(report: string, heading: string): readonly string[] {
  const lines = report.split('\n');
  const start = lines.findIndex((line) => line.startsWith(heading));
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith(' '));
  return end < 0 ? rest : rest.slice(0, end);
}

test.describe('the page watch', () => {
  test('reports a page stuck on its boot script within its bounds, with the held request', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);

    // --- No worker yet, so the context's route holds the boot script itself ---
    const held: Route[] = [];
    await page.context().route('**/tm-boot.js', (route) => {
      held.push(route);
    });
    const watch = tmWatchPage(page);
    try {
      await page.goto('/1', { waitUntil: 'commit' });
      await expect.poll(() => held.length).toBeGreaterThan(0);

      const started = Date.now();
      const report = await watch.report();
      expect(Date.now() - started, 'the report settles within its bounds').toBeLessThan(
        REPORT_BOUND_MS,
      );
      expect(report).toContain('document: loading; boot not run');
      expect(report).toMatch(/navigated to https:\/\/[^/]+\/1/);
      expect(section(report, 'Unanswered requests').join('\n')).toMatch(
        /: GET https:\/\/[^/]+\/tm-boot\.js$/m,
      );
    } finally {
      watch.stop();
      await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  test('lists none of the files the worker answered as unanswered', async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');

    // --- A warm launch: the worker answers the document and the shell's files ---
    const watch = tmWatchPage(page);
    try {
      await page.goto('/1');
      await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toBeVisible();
      // The shell's prefetched chunks are in flight for a moment after the render; once the
      // network is quiet, every one the worker answered must have left the unanswered list.
      await page.waitForLoadState('networkidle');
      const report = await watch.report();
      expect(report).toMatch(/answered 200: GET https:\/\/[^/]+\/1 \(answered by the worker\)/);
      expect(report).toMatch(/^ {2}controller: https:\/\/[^/]+\/ngsw-worker\.js$/m);
      expect(report).toContain('Driver state: NORMAL');
      // Static files: the worker answered every one, so none of the current document's waits.
      // The section ends at the next heading, so a file the warm-up's document requested as it
      // went, which may never end, is listed apart and not read here.
      expect(
        section(report, 'Unanswered requests').filter((line) =>
          /: GET \S+\.(?:js|css|json|woff2|svg)(?:\?\S*)?(?: \(by the worker\))?$/.test(line),
        ),
      ).toEqual([]);
    } finally {
      watch.stop();
    }
  });

  test('keeps the report read before the page went, and says so of a page already closed', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    const late = tmWatchPage(page);
    try {
      // --- Read as a hook reads it, before it leaves the app and closes the page ---
      const before = await readPageReport(page);
      expect(before, "the suite's fixture watches the test's page").not.toBeNull();
      expect(before).toMatch(/^ {2}document: complete; boot run/m);
      expect(before).toMatch(/^ {2}store \(read in \d+ ms\): .*u:\S+\/t1 \[/m);
      expect(before).toContain('Driver state: NORMAL');
      // Chromium's DevTools protocol names each document's loader and the worker's running state.
      expect(before).toMatch(/devtools: document request https:\/\/[^/]+\/1 with loader \S+/);
      expect(before).toMatch(/devtools: the page's document is now loader \S+ \(Navigation\)/);
      expect(before).toMatch(
        /devtools: worker version \S+ \(\S+\/ngsw-worker\.js\): activated, running/,
      );
      await page.goto('about:blank');
      await page.close();

      // --- The fixture's later read returns the same report; a first read now reads nothing ---
      expect(await readPageReport(page)).toBe(before);
      const started = Date.now();
      const after = await late.report();
      expect(Date.now() - started, 'a closed page is not probed').toBeLessThan(1_000);
      expect(after).toContain(
        'the page was closed before the report, so its document, the store and the worker were not read',
      );
      expect(after).toContain('not asked: the page had gone');
      expect(after).toMatch(/navigated to about:blank/);
    } finally {
      late.stop();
    }
  });

  // --- The hooks that leave and close a flow's page: each reads a failed test's page first ---
  const FAILED: AcmeTestOutcome = { status: 'failed', expectedStatus: 'passed' };
  const leaving = [
    {
      hook: 'the hook that releases held user writes',
      leave: (page: Page, outcome: AcmeTestOutcome) => releaseUserWrites(page, outcome),
    },
    {
      hook: 'the hook that ends held pin writes',
      leave: (page: Page, outcome: AcmeTestOutcome) => closeHeld(page, 1, outcome),
    },
  ];
  for (const { hook, leave } of leaving) {
    test(`has ${hook} read a failed test's page before it leaves the app`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await warmUp(page, '/1');
      await leave(page, FAILED);
      expect(page.isClosed()).toBe(true);
      const report = await readPageReport(page);
      expect(report).toMatch(/^ {2}document: complete; boot run/m);
      expect(report).not.toContain('the page was closed before the report');
      expect(report).not.toContain('the page had left the app');
    });
  }

  test("has a hook read nothing of a passing test's page", async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await releaseUserWrites(page, { status: 'passed', expectedStatus: 'passed' });
    // Nothing was read before the page closed, so the first read finds it gone.
    expect(await readPageReport(page)).toContain('the page was closed before the report');
  });
});
