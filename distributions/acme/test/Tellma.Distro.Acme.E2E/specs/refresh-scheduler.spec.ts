// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

import { expect, test } from '../support/acme';
import {
  DASHBOARD,
  type StoredDashboard,
  dashboardAction,
  deleteDashboards,
  holdRuns,
  recordRunFetches,
  recordTileRuns,
  runFetches,
  saveSalesOverview,
  tile,
  tilesSettled,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';

// The dashboard's runs and their scheduler (spec 0035 §11, §18's UI rules),
// over the real server, by request interception: every tile run is sent with
// `Tellma-Priority: low`, so it takes the batch lane; a run the scheduler
// starts once a tile's interval has passed, under Playwright's clock, is a
// background run (`Tellma-Activity: background`) that swaps the tile's
// output in place, with no skeleton and no dimming, except in present mode,
// whose runs keep the session alive; leaving the page aborts every run in
// flight; and a forced refresh supersedes the runs the one before it
// started. Each flow saves "Sales overview" of its own, refreshed every
// minute, and deletes it when it ends; the preference writes the page sends
// are held.

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/** The year the flows' dashboards open on: any year will do, since no flow reads the numbers. */
const YEAR = 2024;

/**
 * The "Updated" times of the page's report tiles, by widget id.
 *
 * @param page - The page.
 * @param ids - The report tiles' widget ids.
 * @returns Each tile's `datetime`, or an empty text before its first result.
 */
function updatedTimes(page: Page, ids: readonly number[]): Promise<string[]> {
  return Promise.all(
    ids.map(
      async (id) =>
        (await tile(page, id)
          .locator(DASHBOARD.updated)
          .getAttribute('datetime')
          .catch(() => '')) ?? '',
    ),
  );
}

test.describe('the refresh scheduler', () => {
  test.beforeEach(async ({ page, cast }) => {
    client = await openTenant(page, cast.admin);
    await holdUserWrites(page.context());
    saved = await saveSalesOverview(page, client, { refreshMinutes: 1 });
  });

  test.afterEach(async ({ page }) => {
    if (saved !== null) {
      await deleteDashboards(page, client, [saved.id]);
      saved = null;
    }
    await releaseUserWrites(page);
  });

  test('every tile run is a low-priority one; a scheduled run is a silent background one, except in present mode', async ({
    page,
  }) => {
    const [pivot, exposure] = saved!.widgetIds as [number, number, number];
    await page.clock.install();
    const runs = await recordTileRuns(page.context());

    // --- The open: each report tile's first run, at low priority and in the foreground ---
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=${YEAR}`);
    await tilesSettled(page);
    expect(runs.map((run) => [run.priority, run.activity])).toEqual([
      ['low', undefined],
      ['low', undefined],
    ]);
    const opened = await updatedTimes(page, [pivot, exposure]);

    // --- A minute on: the scheduler runs both again, in the background, swapping the output in place ---
    await page.clock.fastForward('01:05');
    await expect.poll(() => runs.length).toBe(4);
    expect(runs.slice(2).map((run) => [run.priority, run.activity])).toEqual([
      ['low', 'background'],
      ['low', 'background'],
    ]);
    // A silent run neither drops the output for the skeleton nor dims it.
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(0);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__body--reloading`)).toHaveCount(0);
    await tilesSettled(page);
    await expect.poll(() => updatedTimes(page, [pivot, exposure])).not.toEqual(opened);

    // --- Present mode: the next scheduled runs are foreground ones, still at low priority ---
    await dashboardAction(page, 'dashboard.present').click();
    await expect(page).toHaveURL(/[?&]present=/);
    await page.clock.fastForward('01:05');
    await expect.poll(() => runs.length).toBe(6);
    expect(runs.slice(4).map((run) => [run.priority, run.activity])).toEqual([
      ['low', undefined],
      ['low', undefined],
    ]);
    await tilesSettled(page);
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]present=/);
  });

  test('leaving the dashboard aborts every tile run in flight', async ({ page }) => {
    await recordRunFetches(page.context());
    const hold = await holdRuns(page.context());

    // --- The open's runs, held: both report tiles wait on their skeletons ---
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=${YEAR}`);
    await expect.poll(() => hold.held()).toBe(2);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(2);

    // --- Back to the dashboards' list, in the app: both runs are aborted ---
    await page.locator('main a.tm-details__crumb').click();
    await expect(page).toHaveURL(/\/1\/dashboards$/);
    await expect
      .poll(() => runFetches(page))
      .toEqual([
        { path: '/1/api/web/reports/run', aborted: true },
        { path: '/1/api/web/acme-reports/credit-exposure', aborted: true },
      ]);
    await hold.release();
  });

  test("a forced refresh supersedes the one before it: the earlier runs are aborted, and the later ones' results show", async ({
    page,
  }) => {
    await recordRunFetches(page.context());
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=${YEAR}`);
    await tilesSettled(page);
    const hold = await holdRuns(page.context());

    // --- Refresh, its runs held; then Refresh again ---
    await dashboardAction(page, 'dashboard.refresh').click();
    await expect.poll(() => hold.held()).toBe(2);
    await dashboardAction(page, 'dashboard.refresh').click();
    await expect.poll(() => hold.held()).toBe(4);

    // --- The first refresh's runs are aborted; the second's are not, and land ---
    await expect
      .poll(async () => (await runFetches(page)).slice(2).map((run) => run.aborted))
      .toEqual([true, true, false, false]);
    await hold.release();
    await tilesSettled(page);
    await expect(page.locator(`${DASHBOARD.tile} tm-report-host[data-status="ready"]`)).toHaveCount(
      2,
    );
  });
});
