// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { salesCardSettled } from '../support/details';
import {
  columnHeaders,
  gridRows,
  readsBeforeBarrier,
  recordEntityReads,
  settleSearch,
} from '../support/entity';

// The entity model loads from the device (spec 0029 §4, §18 instant warm
// launch): a warm launch reads the Entities chunk once, from the service
// worker's cache, and asks the server for no metadata; navigation in the
// app to the pages of other entities reads it no more; and with every server
// request held, a page still renders its column headers and filter buttons
// from the model alone.

/** The Entities chunk's path, whatever its hash. */
const ENTITIES_CHUNK = /^\/tm-metadata\/entities-[^/]+\.json$/;

/**
 * The flow's own data reads: the customers' list and record, and the centers' tree; and the users the
 * record's footer names by id, whom the page asks about when the record's read did not name them.
 */
const DATA_READS = [
  '/1/api/web/customers/query',
  '/1/api/web/customers/get',
  '/1/api/web/centers/get-by-parent-ids',
  '/1/api/web/users/query',
];

/** The customer page's sales card's run, which a user who may read the invoice lines sees once. */
const SALES_RUN = '/1/api/web/reports/run';

test.describe('entities load', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1/customers');
  });

  test('a warm launch reads the Entities chunk once from the worker cache and no metadata from the server', async ({
    page,
  }) => {
    // --- Whether the worker answered each read of the chunk, and every read the page sends ---
    const chunks: boolean[] = [];
    page.on('response', (response) => {
      if (ENTITIES_CHUNK.test(new URL(response.url()).pathname)) {
        chunks.push(response.fromServiceWorker());
      }
    });
    const reads = recordEntityReads(page);

    // --- A launch, then a customer's details through its link, then the centers routed in the app ---
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    await expect(columnHeaders(page).first()).toBeVisible();
    await gridRows(page).first().locator('a').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/\S/);
    // The page's sales card runs once as the page lands, before the app leaves it, so that run is
    // always among the reads, never only when it outruns the navigation below.
    const card = await salesCardSettled(page);
    await settleSearch(page, 'centers', () =>
      page.evaluate(() => {
        history.pushState(null, '', '/1/centers');
        dispatchEvent(new PopStateEvent('popstate'));
      }),
    );
    await expect(columnHeaders(page).first()).toBeVisible();

    expect(chunks, 'the Entities chunk was read once, from the worker').toEqual([true]);
    // Any other read, under whatever name, would be one for metadata.
    const others = (await readsBeforeBarrier(page, reads)).filter(
      (path) => !ENTITIES_CHUNK.test(path) && !DATA_READS.includes(path),
    );
    expect(others, 'no read but the data the pages show').toEqual(card ? [SALES_RUN] : []);
  });

  test('with every server request held, the page renders its column headers and filter buttons', async ({
    page,
  }) => {
    const hold = await holdNetwork(page);
    try {
      await page.goto('/1/customers');
      await expect(columnHeaders(page).first()).toBeVisible();
      await expect(page.locator('tm-search-host [data-tm-filters]')).toBeVisible();
      await expect(page.locator('tm-search-host [data-tm-filter]').first()).toBeVisible();
      expect(
        hold.held().length,
        'the page asked the server, and showed without its answer',
      ).toBeGreaterThan(0);
    } finally {
      await hold.release();
    }
  });
});
