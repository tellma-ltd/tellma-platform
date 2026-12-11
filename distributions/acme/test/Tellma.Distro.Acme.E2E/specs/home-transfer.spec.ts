// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Response } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';

// The home route's transfer (spec 0035 §1.1, §17): the home renders from
// the dashboards entry and the widgets' own chunks, so the code a sign-in
// that lands on the home downloads holds none of the details host, the
// entity components, the report host, the share dialog or the chart. The
// published bundles carry no stats file to name a chunk's entry by, so each
// entry is told by a component it alone defines: the compiled definition of
// its selector. The service worker is blocked, so every chunk the page
// loads is a request the page itself sends, and its body is the page's. A
// report's page then loads the report host's code, so the mark is known to
// find what it looks for.

/** Each entry the home leaves out, by the component whose compiled definition marks its code. */
const EXCLUDED: readonly { readonly entry: string; readonly selector: string }[] = [
  { entry: '@tellma/core/details', selector: 'tm-details-host' },
  { entry: '@tellma/core/entity', selector: 'tm-value' },
  { entry: '@tellma/core/reports', selector: 'tm-report-host' },
  { entry: '@tellma/core/sharing', selector: 'tm-share-dialog' },
  { entry: '@tellma/core-ui/chart', selector: 'tm-chart' },
];

test.use({ serviceWorkers: 'block' });

test.describe("the home route's transfer", () => {
  test('a sign-in that lands on the home loads no code of the details, entity, reports, sharing or chart entries', async ({
    page,
    cast,
    text,
  }) => {
    // --- Every script the page loads, from the sign-in on ---
    const scripts: Response[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script' && response.ok()) {
        scripts.push(response);
      }
    });
    // An administrator, who reads the control's report in both tenants.
    await signInAs(page, cast.admin);

    // --- The home, its tiles drawn, and the network quiet after them ---
    await page.goto('/1');
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
    await expect(page.locator('tm-dashboard-tile [aria-busy="true"]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');

    // --- No script holds an excluded entry's component ---
    expect(scripts.length, 'the home loaded its scripts').toBeGreaterThan(0);
    const found: string[] = [];
    for (const script of scripts) {
      const body = await script.text();
      for (const { entry, selector } of EXCLUDED) {
        if (body.includes(`selectors:[["${selector}"]]`)) {
          found.push(`${entry} in ${new URL(script.url()).pathname}`);
        }
      }
    }
    expect(found).toEqual([]);

    // --- The control: a report's page loads the report host, and the mark finds it ---
    const before = scripts.length;
    await page.goto('/1/reports/acme-credit-exposure');
    await expect(page.locator('main tm-report-host')).toBeVisible();
    const marked = await Promise.all(
      scripts
        .slice(before)
        .map(async (script) => (await script.text()).includes('selectors:[["tm-report-host"]]')),
    );
    expect(marked, "the report page's scripts").toContain(true);
  });
});
