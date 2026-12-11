// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test } from '../support/acme';
import {
  DASHBOARD,
  DASHBOARD_TEXT,
  type StoredDashboard,
  deleteDashboards,
  holdRuns,
  saveSalesOverview,
  tile,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { reportSettled } from '../support/reports';

// Hung tile runs never delay navigation (spec 0035 §11, §18's UI rules): a
// dashboard whose report tiles' runs the server never answers still opens
// a report from a tile's options menu, whose page shows and runs its own
// report at once; and the dashboards' list opens from the crumb. The runs
// the dashboard sent stay unanswered all along. The flow saves "Sales
// overview" of its own and deletes it when it ends; the preference writes
// the page sends are held.

/** The dashboard the flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

test.describe('a hung dashboard', () => {
  test.beforeEach(async ({ page, cast }) => {
    client = await openTenant(page, cast.admin);
    await holdUserWrites(page.context());
    saved = await saveSalesOverview(page, client);
  });

  test.afterEach(async ({ page }) => {
    if (saved !== null) {
      await deleteDashboards(page, client, [saved.id]);
      saved = null;
    }
    await releaseUserWrites(page);
  });

  test("delays neither a tile's report page nor the dashboards' list", async ({ page, lang }) => {
    const [pivot] = saved!.widgetIds as [number, number, number];
    const hold = await holdRuns(page.context());

    // --- The dashboard, its report tiles' runs hung ---
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
    await expect.poll(() => hold.held()).toBe(2);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(2);

    // --- The pivot's options open its report, whose own run goes out and lands ---
    hold.pass();
    await tile(page, pivot).locator('.tm-dashboard-tile__options').click();
    await page
      .getByRole('menuitem', { name: DASHBOARD_TEXT[lang].openReport, exact: true })
      .click();
    await expect(page).toHaveURL(/\/1\/reports\/\d+(?:$|\?)/);
    await reportSettled(page);
    expect(hold.held(), "the dashboard's runs are still unanswered").toBe(2);

    // --- Back to the hung dashboard, then the dashboards' list from its crumb ---
    hold.hold();
    await page.goBack();
    await expect(page.locator(DASHBOARD.tile)).toHaveCount(3);
    await page.locator('main a.tm-details__crumb').click();
    await expect(page).toHaveURL(/\/1\/dashboards$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(hold.held(), "the dashboard's runs are still unanswered").toBeGreaterThanOrEqual(2);
    await hold.release();
  });
});
