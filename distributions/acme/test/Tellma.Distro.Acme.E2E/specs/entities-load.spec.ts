// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { holdNetwork, signInAs, tmIsServerPath, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { columnHeaders, gridRows, settleSearch } from '../support/entity';

// The entity model loads from the device (spec 0029 §4, §18 instant warm
// launch): a warm launch reads the Entities chunk once, from the service
// worker's cache, and asks the server for no metadata; navigation in the
// app to the pages of other entities reads it no more; and with every server
// request held, a page still renders its column headers and filter buttons
// from the model alone.

/** The Entities chunk's path, whatever its hash. */
const ENTITIES_CHUNK = /^\/tm-metadata\/entities-[^/]+\.json$/;

/** What a request for entity metadata from the server would look like. */
const METADATA_CALL = /metadata|descriptor|entities|definitions/i;

test.describe('entities load', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1/customers');
  });

  test('a warm launch reads the Entities chunk once from the worker cache and no metadata from the server', async ({
    page,
  }) => {
    // --- Every page request and whether the worker answered it ---
    const chunks: boolean[] = [];
    const calls: string[] = [];
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (ENTITIES_CHUNK.test(path)) {
        chunks.push(response.fromServiceWorker());
      } else if (tmIsServerPath(path) && METADATA_CALL.test(path)) {
        calls.push(path);
      }
    });

    // --- A launch, then a customer's details through its link, then the centers routed in the app ---
    await settleSearch(page, 'customers', () => page.goto('/1/customers'));
    await expect(columnHeaders(page).first()).toBeVisible();
    await gridRows(page).first().locator('a').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/\S/);
    await settleSearch(page, 'centers', () =>
      page.evaluate(() => {
        history.pushState(null, '', '/1/centers');
        dispatchEvent(new PopStateEvent('popstate'));
      }),
    );
    await expect(columnHeaders(page).first()).toBeVisible();

    expect(chunks, 'the Entities chunk was read once, from the worker').toEqual([true]);
    expect(calls, 'no metadata call').toEqual([]);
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
