// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The app's service worker against the real host (spec 0024 §5, §6): once it
// controls the app, it answers a navigation from the shell it cached, and
// that answer carries the content security policy the server's own answer
// carries, so the page runs under the same policy whichever side answered.

/** The violation the page reported when it loaded an image its policy refuses. */
interface ImageProbe {
  /** The directive the load violated, or `null` when the page reported no violation. */
  readonly directive: string | null;
  /** The policy the violation was reported against, or `null` when there was none. */
  readonly policy: string | null;
}

/** An image on a host the policy's img-src refuses, and that never resolves anyway. */
const REFUSED_IMAGE = 'https://refused.invalid/probe.png';

/** How long the page waits for the violation's report, in milliseconds. */
const REPORT_WAIT_MS = 5_000;

test.describe('the service worker', () => {
  test("a page it answers carries the server's content security policy and runs under it", async ({
    browser,
    cast,
  }) => {
    // A context of its own, without the suite's policy watch: the flow sets off one violation on
    // purpose, to see the policy at work.
    const context = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      ignoreHTTPSErrors: true,
      locale: test.info().project.use.locale,
    });
    try {
      const page = await context.newPage();
      await signInAs(page, cast.admin);
      await warmUp(page, '/1');

      // --- The server's own answer to a navigation, which never passes the worker ---
      // Playwright's own HTTP client can see a reset before any answer; a GET has no side effects, so retry it once.
      const served = await context.request.get('/1', {
        headers: { 'Sec-Fetch-Mode': 'navigate', Accept: 'text/html' },
        maxRetries: 1,
      });
      expect(served.status()).toBe(200);
      const policy = served.headers()['content-security-policy'];
      expect(policy, "the server's policy").toMatch(/^default-src 'self'; script-src 'self';/);

      // --- The worker's answer to the same navigation carries the same policy ---
      const answered = await page.goto('/1');
      expect(answered?.fromServiceWorker(), 'the worker answered the navigation').toBe(true);
      expect(answered?.headers()['content-security-policy'], "the worker's answer's policy").toBe(
        policy,
      );

      // --- The page runs under it: an image from another host is refused, against that policy ---
      // A script the test evaluates in the page may compile text whatever the policy, so the
      // probe is a load: the page's policy is what refuses it.
      const probe = await page.evaluate(
        ({ url, waitMs }): Promise<ImageProbe> =>
          new Promise((resolve) => {
            document.addEventListener(
              'securitypolicyviolation',
              (event) =>
                resolve({ directive: event.effectiveDirective, policy: event.originalPolicy }),
              { once: true },
            );
            setTimeout(() => resolve({ directive: null, policy: null }), waitMs);
            new Image().src = url;
          }),
        { url: REFUSED_IMAGE, waitMs: REPORT_WAIT_MS },
      );
      expect(probe).toEqual({ directive: 'img-src', policy });
    } finally {
      await context.close();
    }
  });
});
