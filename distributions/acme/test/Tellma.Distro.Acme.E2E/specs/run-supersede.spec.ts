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
// disabled meanwhile. The abort is then followed to the network, under the
// app's service worker: the runs go past the worker, which relays none of
// them, so the request that left for the server is the page's own and fails
// with its abort, and the server sees its client go. That the server then
// cancels the statement in SQL is the server's runs suite's to show, since
// nothing of it reaches the page.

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
    // The context's route, which would see a run the worker relayed as well as the page's own.
    await page.context().route('**/1/api/web/reports/run', (route) => void held.push(route));
    const aborted: Request[] = [];
    page.on('requestfailed', (request) => {
      if (request.url().endsWith('/reports/run')) {
        aborted.push(request);
      }
    });
    // A run the worker sent on in the page's place, which would outlive the page's abort.
    const relayed: Request[] = [];
    page.context().on('request', (request) => {
      if (request.url().endsWith('/reports/run') && request.serviceWorker() !== null) {
        relayed.push(request);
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

    // --- To the network: the superseded requests that left for the server fail too ---
    // A held route's request is the one the network would see. The worker relayed none of the
    // runs, so each is the page's own, and it fails once the page aborts it: released, it would
    // never reach the server.
    expect(relayed, 'the runs the service worker sent on').toEqual([]);
    for (const route of held.slice(0, -1)) {
      expect(route.request().serviceWorker(), "the run is the page's own").toBeNull();
      await expect
        .poll(() => route.request().failure()?.errorText ?? null, {
          message: 'the superseded run was aborted on the network',
        })
        .not.toBeNull();
    }
  });
});
