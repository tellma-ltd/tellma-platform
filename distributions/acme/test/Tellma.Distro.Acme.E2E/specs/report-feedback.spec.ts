// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  EMPTY_YEAR,
  REPORT_TEXT,
  SALES_BY_CENTER,
  clientHeader,
  STUDIO_DRAG_VIEWPORT,
  dragField,
  openStudio,
  pivotGrid,
  reportId,
  reportSettled,
  studioItems,
  switchKind,
} from '../support/reports';
import { shownFrame, watchFrame } from '../support/shell';

// Instant feedback (spec 0034 §15's UI rules): a parameter's commit dims the
// held output and starts the reloading bar in the frame after its key, while
// the run it starts is still held on the server's side; a pivot's toggle
// shows the expanded rows in the frame after its click with no request, the
// cube being local; and a field dropped into the studio's rows shows as an
// item in the frame after the drop. A frame probe counts the frames from the
// input to the first one painted with the change.

/** The held output's dimmed body and the started reloading bar. */
const RELOADING = [
  'main tm-report-host .tm-report-host__body--reloading',
  'main tm-report-host tm-progress-bar.tm-report-host__bar:not(.tm-progress-bar--hidden)',
] as const;

test.describe('report feedback', () => {
  // Frame probes' timing, which the worker's install on the first page would skew: the report's
  // feedback is not about the worker.
  blockServiceWorker();

  test('a commit dims the output and starts the bar, a toggle expands its rows, and a drop shows its item, each in the next frame @perf', async ({
    page,
    cast,
    lang,
  }) => {
    await signInAs(page, cast.admin);
    const client = await clientHeader(page);
    const id = await reportId(page, client, SALES_BY_CENTER);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();
    const frames: Record<string, number> = {};

    // --- A toggle: the expanded rows show at once, and nothing is sent ---
    let sent = 0;
    page.on('request', (request) => {
      if (request.url().includes('/1/api/web/reports/')) {
        sent++;
      }
    });
    await watchFrame(page, 'click', 'main tm-report-host tbody tr[aria-level="2"]');
    await pivotGrid(page).locator('tr[aria-expanded="false"] .tm-pivot__twisty').first().click();
    frames['toggle'] = await shownFrame(page, "the toggle's rows");
    expect(sent, 'a toggle sends nothing').toBe(0);

    // --- A commit, its run held: the output dims and the bar starts ---
    const held: Route[] = [];
    // The context's route, which sees the runs of every tab of the context.
    await page.context().route('**/1/api/web/reports/run', (route) => void held.push(route));
    const field = page.locator('main tm-report-parameter-field input').first();
    await field.fill(String(EMPTY_YEAR));
    await watchFrame(page, 'keydown', [...RELOADING], { key: 'Enter' });
    await field.press('Enter');
    frames['commit'] = await shownFrame(page, "the commit's dimmed output and bar");
    await expect.poll(() => held.length).toBe(1);
    // Released before the route goes: an unroute settles the requests it still holds.
    await Promise.all(held.map((route) => route.continue()));
    await page.context().unroute('**/1/api/web/reports/run');
    await reportSettled(page);

    // --- A drop: the dragged field shows as an item of the rows ---
    await page.setViewportSize(STUDIO_DRAG_VIEWPORT);
    await openStudio(page, 'acme.SalesInvoiceLine');
    await switchKind(page, REPORT_TEXT[lang].kinds.Pivot);
    await watchFrame(page, 'drop', 'tm-studio-terms[data-list="rows"] .tm-studio-terms__open');
    await dragField(page, 'Center', 'rows');
    frames['drop'] = await shownFrame(page, "the drop's item");
    await expect(studioItems(page, 'rows')).toHaveCount(1);

    expect(frames).toEqual({ toggle: 1, commit: 1, drop: 1 });
  });
});
