// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Request, Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  SALES_BY_CENTER,
  clientHeader,
  pivotGrid,
  reportHost,
  reportId,
  reportSettled,
} from '../support/reports';

// Non-blocking runs (spec 0034 §15's UI rules): three parameter commits in a
// row, each before the last run answered, apply the last alone. The host
// keeps one resource, so each new commit aborts the run before it: the
// browser reports the two superseded runs as aborted, the output shows the
// last one's result, and the address carries its argument. The bar is never
// disabled meanwhile. The abort is then followed past the app's service
// worker, which sends the runs once it controls the page: the request it
// sent on must fail too, so the server sees its client go. That the server
// then cancels the statement in SQL is the server's runs suite's to show,
// since nothing of it reaches the page.

test.describe('run supersede', () => {
  test('three commits in a row: the last applies, the two before it are aborted', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    // Warm, so the service worker controls the page and sends its runs, as it does for a user.
    await warmUp(page, '/1');
    const client = await clientHeader(page);
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();
    expect(
      await page.evaluate(() => navigator.serviceWorker.controller !== null),
      'the service worker controls the page',
    ).toBe(true);

    // --- Every run is held until the three commits are in ---
    const held: Route[] = [];
    // The context's route: the app's service worker may send the run, and a page's routes never see a worker's requests.
    await page.context().route('**/1/api/web/reports/run', (route) => void held.push(route));
    const aborted: Request[] = [];
    page.on('requestfailed', (request) => {
      if (request.url().endsWith('/reports/run')) {
        aborted.push(request);
      }
    });

    // --- Three commits: two years back, one year back, then this year ---
    const year = new Date().getFullYear();
    const field = page.locator('main tm-report-parameter-field input').first();
    for (const [index, value] of [year - 2, year - 1, year].entries()) {
      await expect(field).toBeEditable();
      await field.fill(String(value));
      await field.press('Enter');
      await expect.poll(() => held.length).toBe(index + 1);
    }

    // --- The two superseded runs were aborted in the page ---
    await expect.poll(() => aborted.length).toBe(2);

    // --- The last one answers and applies ---
    const last = held.at(-1)!;
    expect(JSON.parse(last.request().postData() ?? '{}')).toMatchObject({
      arguments: { Year: year },
    });
    await last.continue();
    await reportSettled(page);
    await expect(reportHost(page)).toHaveAttribute('data-status', 'ready');
    await expect(pivotGrid(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]p\\.Year=${year}(?:$|&)`));

    // --- Past the service worker: the superseded requests it sent on fail too ---
    // A held route's request is the worker's own, the one the network would see: it fails only
    // when the page's abort reaches it. The worker does not pass the abort on, so its requests
    // stay open and, released, would run to the end on the server. A known gap, pinned as it
    // stands so its fix shows; the steps above fail as usual.
    test.fail(true, "The service worker does not pass a run's abort on to the request it sent.");
    for (const route of held.slice(0, -1)) {
      await expect
        .poll(() => route.request().failure()?.errorText ?? null, {
          message: 'the superseded run was aborted upstream',
        })
        .not.toBeNull();
    }
  });
});
