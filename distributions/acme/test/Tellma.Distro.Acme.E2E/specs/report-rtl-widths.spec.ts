// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import {
  CREDIT_EXPOSURE_PATH,
  CREDIT_EXPOSURE_RUN,
  SALES_BY_CENTER,
  clientHeader,
  openStudio,
  pivotGrid,
  recordRuns,
  reportId,
  reportSettled,
} from '../support/reports';
import { gridRows, settled } from '../support/search';

// The report surfaces right to left at a phone's, a tablet's, a small
// laptop's and a desktop's width (spec 0034 §14, §15's RTL row): the Arabic
// project's administrator opens the seeded pivot's page, the credit exposure
// report's page, the reports page and the studio. At each width the
// document runs right to left and never scrolls sideways; a wide pivot
// scrolls inside its own box. Below `sm` the parameter bar is a Parameters
// button and a one-line summary (spec 0034 §4.2): its end drawer opens
// inside the viewport, and its Apply commits both of the credit exposure
// report's fields in one run. Geometry only: the journeys are the other
// flows'. The user's preference writes are held, so the arguments a run
// remembers stay on the device and never reach the shared administrator.

/** The widths, in CSS pixels: a phone's, a tablet's, a small laptop's and a desktop's. */
const WIDTHS = [390, 768, 992, 1440] as const;

/** The viewport's height at every width. */
const HEIGHT = 900;

/** The slack, in CSS pixels, a measured edge may sit past the viewport's by rounding. */
const SLACK = 1;

/**
 * Checks that the document runs right to left and is no wider than the
 * viewport, so the page never scrolls sideways.
 *
 * @param page - The page.
 * @param what - What the page shows, named in a failure.
 */
async function expectFits(page: Page, what: string): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `${what} scrolls sideways by ${overflow} px`).toBeLessThanOrEqual(SLACK);
}

/**
 * Checks that an element lies inside the viewport's width.
 *
 * @param page - The page.
 * @param element - The element.
 * @param what - The element, named in a failure.
 */
async function expectInside(page: Page, element: Locator, what: string): Promise<void> {
  const box = (await element.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x, `${what}'s left edge`).toBeGreaterThanOrEqual(-SLACK);
  expect(box.x + box.width, `${what}'s right edge`).toBeLessThanOrEqual(width + SLACK);
}

test.describe('the report surfaces right to left at four widths', () => {
  // Each page's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  test.beforeEach(async ({ page, cast, lang }) => {
    test.skip(lang !== 'ar', 'The right-to-left widths are the Arabic project’s alone.');
    await signInAs(page, cast.admin);
    await holdUserWrites(page.context());
  });

  test.afterEach(async ({ page }) => {
    await releaseUserWrites(page);
  });

  for (const width of WIDTHS) {
    test(`a report page, the reports page and the studio fit ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: HEIGHT });
      const client = await clientHeader(page);
      const runs = await recordRuns(page.context(), CREDIT_EXPOSURE_RUN);

      // --- The seeded pivot: the page fits, the pivot inside its own box ---
      const pivot = await reportId(page, client, SALES_BY_CENTER);
      await page.goto(`/1/reports/${pivot}`);
      await reportSettled(page);
      await expect(pivotGrid(page)).toBeVisible();
      await expectFits(page, "the seeded pivot's page");

      // --- The credit exposure report: inline fields, or below sm its button and drawer ---
      await page.goto(CREDIT_EXPOSURE_PATH);
      await reportSettled(page);
      await expectFits(page, "the credit exposure report's page");
      const compact = page.locator('main .tm-report-parameter-bar__compact');
      if (width < 576) {
        await expect(compact.locator('.tm-report-parameter-bar__summary')).toBeVisible();
        await compact.getByRole('button').click();
        const drawer = page.getByRole('dialog').filter({
          has: page.locator('tm-report-parameter-drawer'),
        });
        await expect(drawer.locator('tm-report-parameter-field')).toHaveCount(3);
        await expectInside(page, drawer, 'the parameters drawer');
        await expectFits(page, 'the page with its parameters drawer open');

        // Both fields held, then Apply commits them in one run.
        const before = runs.length;
        const asOf = drawer.locator('tm-report-parameter-field[data-key="AsOf"] input').first();
        await asOf.fill('15/01/2026');
        await asOf.press('Tab');
        const customer = drawer
          .locator('tm-report-parameter-field[data-key="Customer"] input')
          .first();
        await customer.fill('Al Noor');
        await page.getByRole('option').filter({ hasText: 'C-001' }).first().click();
        expect(runs.length, 'the drawer holds its fields until Apply').toBe(before);
        await drawer.locator('tm-report-parameter-drawer [tmModalFooter] button').last().click();
        await expect(drawer).toBeHidden();
        await expect(page).toHaveURL(/[?&]p[.]AsOf=2026-01-15(?:$|&)/);
        await expect(page).toHaveURL(/[?&]p[.]Customer=\d+(?:$|&)/);
        await expect.poll(() => runs.length).toBe(before + 1);
        expect(runs.at(-1)).toMatchObject({ asOf: '2026-01-15', customer: expect.any(Number) });
        await reportSettled(page);
        await expectFits(page, "the credit exposure report's page after Apply");
      } else {
        await expect(compact).toHaveCount(0);
        await expect(page.locator('main tm-report-parameter-field')).toHaveCount(3);
      }

      // --- The reports page ---
      await page.goto('/1/reports');
      await expect(gridRows(page).first()).toBeVisible({ timeout: 15_000 });
      await settled(page);
      await expectFits(page, 'the reports page');

      // --- The studio ---
      await openStudio(page, 'acme.SalesInvoiceLine');
      await expect(page.locator('tm-studio-definition')).toBeVisible();
      await expectFits(page, 'the studio');
    });
  }
});
