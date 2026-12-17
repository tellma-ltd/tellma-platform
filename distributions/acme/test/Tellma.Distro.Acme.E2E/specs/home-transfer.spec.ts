// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { customerId } from '../support/details';
import {
  SALES_BY_CENTER,
  deleteReports,
  freshTitle,
  pageAction,
  reportId,
  reportSettled,
  saveReport,
} from '../support/reports';

// The home route's transfer (spec 0035 §1.1, §17): the home renders from
// the dashboards entry and the widgets' own chunks, so the code a sign-in
// that lands on the home downloads holds none of the details host, the
// entity components, the report host, the share dialog or the chart. The
// published bundles carry no stats file to name a chunk's entry by, so each
// entry is told by a component it alone defines: the compiled definition of
// its selector. The service worker is blocked, so every chunk the page
// loads is a request the page itself sends. Each chunk's address carries a
// hash of its content, so the flow reads a body by fetching that address
// again, which a later page cannot evict as it can the browser's own copy.
// Each mark then has a control: a page that loads its entry shows the mark
// in the code it loads, so no mark can pass for want of anything to find. A
// customer's details page holds the details host and a value; the credit
// exposure report's page the report host; a stored report's share dialog
// the share dialog; and a chart report, saved by the flow and deleted when
// it ends, the chart.

/** Each entry the home leaves out, by the component whose compiled definition marks its code. */
const EXCLUDED: readonly { readonly entry: string; readonly selector: string }[] = [
  { entry: '@tellma/core/details', selector: 'tm-details-host' },
  { entry: '@tellma/core/entity', selector: 'tm-value' },
  { entry: '@tellma/core/reports', selector: 'tm-report-host' },
  { entry: '@tellma/core/sharing', selector: 'tm-share-dialog' },
  { entry: '@tellma/core-ui/chart', selector: 'tm-chart' },
];

test.use({ serviceWorkers: 'block' });

/**
 * The compiled definition of a component's selector, as the build emits it.
 *
 * @param selector - The component's selector.
 * @returns The text that marks its code.
 */
function mark(selector: string): string {
  return `selectors:[["${selector}"]]`;
}

/**
 * A script's body, fetched again from its address: a chunk's address names
 * its content, so the fetch returns what the page loaded.
 *
 * @param page - The page.
 * @param url - The script's address.
 * @returns Its body.
 */
async function bodyOf(page: Page, url: string): Promise<string> {
  // Playwright's own HTTP client can see a reset before any answer; a GET has no side effects, so retry it once.
  const response = await page.request.get(url, { maxRetries: 1 });
  expect(response.ok(), `the script ${url}`).toBe(true);
  return response.text();
}

/**
 * Opens a page that loads entries the home leaves out, waits for what shows
 * them, and asserts that the scripts it loaded hold each mark.
 *
 * @param page - The page.
 * @param scripts - Every script the page loaded so far, which this call's loads extend.
 * @param open - Opens the page and returns what shows once the entries are in.
 * @param selectors - The marks' components.
 */
async function control(
  page: Page,
  scripts: readonly string[],
  open: () => Promise<Locator>,
  selectors: readonly string[],
): Promise<void> {
  const before = scripts.length;
  await expect(await open()).toBeVisible();
  const bodies = await Promise.all(scripts.slice(before).map((url) => bodyOf(page, url)));
  for (const selector of selectors) {
    expect(
      bodies.some((body) => body.includes(mark(selector))),
      `${selector}'s mark in ${page.url()}'s scripts`,
    ).toBe(true);
  }
}

test.describe("the home route's transfer", () => {
  test('a sign-in that lands on the home loads no code of the details, entity, reports, sharing or chart entries', async ({
    page,
    cast,
    text,
  }) => {
    // --- Every script the page loads, from the sign-in on ---
    const scripts: string[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'script' && response.ok()) {
        scripts.push(response.url());
      }
    });
    // An administrator, who reads every control's page in both tenants.
    await signInAs(page, cast.admin);

    // --- The home, its tiles drawn, and the network quiet after them ---
    const call = page.waitForRequest((request) => request.url().includes('/1/api/web/'));
    await page.goto('/1');
    const client = (await call).headers()['tellma-client']!;
    await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible();
    await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
    await expect(page.locator('tm-dashboard-tile [aria-busy="true"]')).toHaveCount(0);
    await page.waitForLoadState('networkidle');

    // --- No script holds an excluded entry's component ---
    expect(scripts.length, 'the home loaded its scripts').toBeGreaterThan(0);
    const found: string[] = [];
    for (const script of scripts) {
      const body = await bodyOf(page, script);
      for (const { entry, selector } of EXCLUDED) {
        if (body.includes(mark(selector))) {
          found.push(`${entry} in ${new URL(script).pathname}`);
        }
      }
    }
    expect(found).toEqual([]);

    // --- The controls: each mark is found where its entry loads ---
    const customer = await customerId(page, client, 'C-005');
    await control(
      page,
      scripts,
      async () => {
        await page.goto(`/1/customers/${customer}`);
        return page.locator('main tm-details-host tm-value').first();
      },
      ['tm-details-host', 'tm-value'],
    );
    await control(
      page,
      scripts,
      async () => {
        await page.goto('/1/reports/acme-credit-exposure');
        return page.locator('main tm-report-host');
      },
      ['tm-report-host'],
    );
    const pivot = await reportId(page, client, SALES_BY_CENTER);
    await control(
      page,
      scripts,
      async () => {
        await page.goto(`/1/reports/${pivot}`);
        await reportSettled(page);
        await pageAction(page, 'report.share').click();
        return page.locator('tm-share-dialog [data-tm-people]');
      },
      ['tm-share-dialog'],
    );
    const chart = await saveReport(page, client, {
      title: freshTitle('Transfer chart'),
      root: 'acme.SalesInvoiceLine',
      kind: 'Chart',
      document: {
        formatVersion: 1,
        chart: {
          type: 'column',
          dimensions: [{ expr: 'Center.Name' }],
          measure: { expr: 'sum(Amount)' },
        },
      },
    });
    try {
      await control(
        page,
        scripts,
        async () => {
          await page.goto(`/1/reports/${chart}`);
          await reportSettled(page);
          return page.locator('main tm-chart').first();
        },
        ['tm-chart'],
      );
    } finally {
      await deleteReports(page, client, [chart]);
    }
  });
});
