// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Request, Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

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
// disabled meanwhile. That an abort reaches SQL is the server's runs suite's
// to show.

test.describe('run supersede', () => {
  test('three commits in a row: the last applies, the two before it are aborted', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.admin);
    const client = await clientHeader(page);
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();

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

    // --- The two superseded runs were aborted; the last one answers and applies ---
    await expect.poll(() => aborted.length).toBe(2);
    const last = held.at(-1)!;
    expect(JSON.parse(last.request().postData() ?? '{}')).toMatchObject({
      arguments: { Year: year },
    });
    // Released before the route goes: an unroute settles the requests it still holds.
    await last.continue();
    await page.context().unroute('**/1/api/web/reports/run');
    await reportSettled(page);
    await expect(reportHost(page)).toHaveAttribute('data-status', 'ready');
    await expect(pivotGrid(page)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`[?&]p\\.Year=${year}(?:$|&)`));
    // The aborted routes are dropped: their requests ended at the browser.
    await Promise.all(held.slice(0, -1).map((route) => route.abort().catch(() => undefined)));
  });
});
