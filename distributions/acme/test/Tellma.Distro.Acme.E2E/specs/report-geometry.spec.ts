// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import {
  SALES_BY_CENTER,
  clientHeader,
  pageAction,
  pivotGrid,
  reportHost,
  reportId,
  reportSettled,
  switchLanguage,
} from '../support/reports';
import { type Box, boxes } from '../support/shell';

// Stable layout (spec 0034 §15's UI rules): the report page's header, its
// parameter band and its output box keep their place and size across the
// first load, a refresh, a failed run, a run with no data and a language
// switch. The band's height depends only on the parameters and the width,
// and every state draws inside the output box. In the other language the
// header's and the band's edges mirror, so their block offsets and heights
// are compared there, and the output box whole.

/** The parts measured: the title row's heading, the band's bar and the output box. */
const PARTS = {
  header: 'main h1',
  band: 'main tm-report-parameter-bar',
  output: 'main tm-report-host .tm-report-host__output',
} as const;

/** The parts' boxes, by part. */
type Measured = Readonly<Record<keyof typeof PARTS, Box>>;

/**
 * Measures the parts, each the first match of its selector.
 *
 * @param page - The page.
 * @returns The boxes.
 */
async function measure(page: Page): Promise<Measured> {
  const measured: Partial<Record<keyof typeof PARTS, Box>> = {};
  for (const [part, selector] of Object.entries(PARTS) as [keyof typeof PARTS, string][]) {
    const found = Object.values(await boxes(page, selector));
    expect(found.length, `${part} is on the page`).toBeGreaterThan(0);
    measured[part] = found[0]!;
  }
  return measured as Measured;
}

/**
 * What a language switch keeps: the header's and the band's block offsets
 * and heights, and the output box's, with its width and its inline start
 * measured from the side the language starts at.
 *
 * @param measured - The boxes.
 * @param rtl - Whether the language reads right to left.
 * @param viewport - The viewport's width.
 * @returns What a language switch keeps.
 */
function blockOf(measured: Measured, rtl: boolean, viewport: number): object {
  const { output } = measured;
  return {
    header: { y: measured.header.y, height: measured.header.height },
    band: { y: measured.band.y, height: measured.band.height },
    output: { ...output, x: rtl ? viewport - output.x - output.width : output.x },
  };
}

/**
 * Opens the seeded pivot's page and measures it once it has drawn.
 *
 * @param page - The page, signed in.
 * @returns The boxes.
 */
async function openPivot(page: Page): Promise<Measured> {
  const client = await clientHeader(page);
  const id = await reportId(page, client, SALES_BY_CENTER);
  await page.goto(`/1/reports/${id}`);
  await reportSettled(page);
  await expect(pivotGrid(page)).toBeVisible();
  return measure(page);
}

test.describe('report geometry', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.admin);
    await holdUserWrites(page.context());
  });

  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  test('the header, the band and the output keep their boxes across load, refresh, error and no data', async ({
    page,
  }) => {
    // --- The first load ---
    const loaded = await openPivot(page);

    // --- A refresh ---
    const refreshed = page.waitForResponse((response) => response.url().endsWith('/reports/run'));
    await pageAction(page, 'report.refresh').click();
    await refreshed;
    await reportSettled(page);
    expect(await measure(page), 'after a refresh').toEqual(loaded);

    // --- A failed run: the error state draws inside the output box ---
    // The context's route: the app's service worker may send the run, and a page's routes never see a worker's requests.
    await page.context().route('**/1/api/web/reports/run', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/problem+json',
        body: '{"code":"server"}',
      }),
    );
    await pageAction(page, 'report.refresh').click();
    await expect(reportHost(page)).toHaveAttribute('data-status', 'error');
    await reportSettled(page);
    expect(await measure(page), 'after an error').toEqual(loaded);
    await page.context().unroute('**/1/api/web/reports/run');

    // --- No data: last year's sales ---
    const field = page.locator('main tm-report-parameter-field input').first();
    await field.fill(String(new Date().getFullYear() - 1));
    await field.press('Enter');
    await expect(reportHost(page).locator('tm-empty-state[data-state="no-data"]')).toBeVisible();
    expect(await measure(page), 'with no data').toEqual(loaded);
  });

  test('a language switch keeps the boxes, their edges mirrored', async ({ page, lang }) => {
    // The Arabic text sets the title row and the band 4 px taller than the
    // English, and the output box 4 px lower: the page's heights follow the
    // language's line height, where the rule asks that they not. A known
    // gap, pinned as it stands so its fix shows.
    test.fail(
      true,
      'The title row and the parameter band are 4 px taller in Arabic than in English.',
    );
    const width = page.viewportSize()!.width;
    const loaded = await openPivot(page);
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await switchLanguage(page, lang, other);
    await reportSettled(page);
    expect(blockOf(await measure(page), other === 'ar', width), 'in the other language').toEqual(
      blockOf(loaded, lang === 'ar', width),
    );
  });
});
