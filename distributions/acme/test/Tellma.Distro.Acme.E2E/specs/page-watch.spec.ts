// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, tmWatchPage, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeTestOutcome, expect, readPageReport, test } from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { VIEW_TOGGLE_MS, viewToggle } from '../support/search';
import { closeHeld, holdPreferenceWrites } from '../support/shell';

// The page watch, whose report the suite's fixture prints for a failed test:
// on a page stuck on its boot script the report still comes back within its
// bounds and names the document's state and the held request; on a page that
// runs while no script in its own world is answered it says so, and on a warm
// app it lists none of the requests the service worker answered as
// unanswered. The report a hook reads before it leaves and closes the page
// holds the live app's document, store and worker, and is the one the
// fixture prints; a report read only after the page closed says so at once.
// The hooks that leave and close a flow's page read it first when the test
// has failed, and only then, and have the page send nothing as it goes. In
// Chromium, a departing document's load is logged as failed while that
// document is still the page's, before the commit that replaces it, the
// order the report's readers rely on.

/** The longest a report may take: five reads capped at 5 s each, and the 2 s telemetry wait. */
const REPORT_BOUND_MS = 30_000;

/** The local-storage item that lists the preference writes a departing page sent. */
const SENT_LEAVING = 'e2e.sent-leaving';

/** The path of the request a test sends and holds, which no endpoint answers. */
const PROBE_PATH = '/1/api/web/page-watch-probe';

/** A failure line of that request. */
const PROBE_FAILED =
  /devtools: failed \(net::ERR_ABORTED\): https:\/\/[^/]+\/1\/api\/web\/page-watch-probe;/;

/** The part of a failure line for a load that failed before any answer while its document was the page's, with that loader. */
const CANCELLED_CURRENT =
  /sent by document loader (\S+), still the page's document; no answer had begun/;

/** A commit line, with the loader of the document it commits. */
const COMMIT = /devtools: the page's document is now loader (\S+) /;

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

  test('says that a page runs when no script in its own world is answered', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await page.goto('/1');
    await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toBeVisible();
    const watch = tmWatchPage(page);
    // Playwright's hold on the page's own world, lost: what it is asked there is never answered.
    page.evaluate = () => new Promise<never>(() => undefined);
    try {
      expect(await watch.report()).toMatch(
        /^ {2}document: no answer in 5 s; Playwright's own script world read the page's text, so the page runs: \S.*$/m,
      );
    } finally {
      // The method again, for the report the suite reads of this page when the test fails.
      delete (page as { evaluate?: unknown }).evaluate;
      watch.stop();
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
      // The context's cookies by name: the signed-in session's two among them.
      expect(before).toMatch(/^ {2}cookies: .*\b__Host-tellma\.session\b.*\btellma\.profile\b/m);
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

  // --- Chromium's order: a departing document's loads fail before the commit that replaces it ---
  test("logs a departing document's held request as failed while still the page's, before the next commit", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    // A document the worker answered, as in the cases the report is read for. One the worker
    // only claimed after it loaded was seen to log no failure for a load cut off as it went, only
    // the worker's request left behind.
    await page.goto('/1');
    await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toBeVisible();
    // That document sends a request that is held, so it is still loading when the page navigates away.
    const held: Route[] = [];
    await page.context().route(`**${PROBE_PATH}`, (route) => {
      held.push(route);
    });
    try {
      await page.evaluate((path) => {
        void fetch(path, { method: 'POST' }).catch(() => undefined);
      }, PROBE_PATH);
      await expect.poll(() => held.length).toBeGreaterThan(0);
      await page.goto('/1');
      await expect(page.locator('tm-app-bar .tm-app-bar__tenant')).toBeVisible();

      // --- The fixture's watch, which started before the sign-in, saw every commit ---
      const report = await readPageReport(page);
      expect(report, "the suite's fixture watches the test's page").not.toBeNull();
      const events = section(report!, 'Events');
      const commits = events.map((line) => COMMIT.exec(line)?.[1]);

      // --- The held request failed, still the page's document, with no answer ---
      const failure = events.findIndex((line) => PROBE_FAILED.test(line));
      expect(failure, 'the held request has a failure line').toBeGreaterThanOrEqual(0);
      const loader = CANCELLED_CURRENT.exec(events[failure])?.[1];
      expect(loader, events[failure]).toBeDefined();

      // --- That loader was the latest commit before the failure, and the next commit replaces it ---
      expect(commits.slice(0, failure).findLast((id) => id !== undefined)).toBe(loader);
      const next = commits.slice(failure + 1).find((id) => id !== undefined);
      expect(next, 'a commit follows the failure').toBeDefined();
      expect(next).not.toBe(loader);
    } finally {
      await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
    }
  });

  // --- The hooks that leave and close a flow's page: each reads a failed test's page first ---
  const FAILED: AcmeTestOutcome = { status: 'failed', expectedStatus: 'passed' };
  const leaving = [
    {
      hook: 'the hook that releases held user writes',
      hold: (page: Page): Promise<readonly Route[]> => holdUserWrites(page.context()),
      leave: (page: Page, outcome: AcmeTestOutcome) => releaseUserWrites(page, outcome),
    },
    {
      hook: 'the hook that ends held pin writes',
      hold: (page: Page): Promise<readonly Route[]> => holdPreferenceWrites(page),
      leave: (page: Page, outcome: AcmeTestOutcome) => closeHeld(page, 1, outcome),
    },
  ];
  for (const { hook, hold, leave } of leaving) {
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

    test(`has ${hook} leave a page that sends none of a choice just made`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.user);
      await warmUp(page, '/1');
      // The page itself lists what it sends once it is going, since no route sees that, and local
      // storage outlives the page. The listener comes before the hold's, which stops the event.
      await page.context().addInitScript((item) => {
        let leaving = false;
        window.addEventListener('pagehide', () => (leaving = true), true);
        const send = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const url = input instanceof Request ? input.url : String(input);
          if (leaving && url.includes('/users/me/preferences/')) {
            localStorage.setItem(item, `${localStorage.getItem(item) ?? ''} ${url}`);
          }
          return send(input, init);
        };
      }, SENT_LEAVING);
      await hold(page);

      // --- The app saves the choice two seconds after it is made, so it is still queued ---
      await page.goto('/1/customers?view=grid');
      await expect(viewToggle(page)).toBeVisible({ timeout: VIEW_TOGGLE_MS });
      await viewToggle(page).getByRole('radio').nth(1).click();
      await expect(page).toHaveURL('/1/customers?view=tiles');
      await leave(page, { status: 'passed', expectedStatus: 'passed' });

      const { origins } = await page.context().storageState();
      const sent = origins.flatMap(({ localStorage: items }) =>
        items.filter(({ name }) => name === SENT_LEAVING).map(({ value }) => value),
      );
      expect(sent, 'the preference writes the departing page sent').toEqual([]);
    });

    test(`has ${hook} end the writes of a flow held in another tenant too`, async ({
      page,
      cast,
    }) => {
      // The editor's roles read the customers in both tenants.
      await signInAs(page, cast.editor);
      await warmUp(page, '/1');
      const held = await hold(page);
      // The app saves the page visited as a recent one, two seconds later.
      await page.goto('/2/customers?view=grid');
      await expect
        .poll(() => held.map((route) => new URL(route.request().url()).pathname))
        .toEqual(['/2/api/web/users/me/preferences/set']);
      await leave(page, { status: 'passed', expectedStatus: 'passed' });
      expect(held).toEqual([]);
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
