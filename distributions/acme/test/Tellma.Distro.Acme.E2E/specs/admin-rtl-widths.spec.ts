// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';

import { ACME_TENANTS, expect, test } from '../support/acme';
import { permissionCell } from '../support/admin';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';

// The stock admin pages right to left at a phone's, a tablet's and a small
// laptop's width (spec 0032 §14): the Arabic project's administrator reads
// the users' search page and the sample New user with its memberships'
// Period pane open, a role's permissions with a Filter cell's popup open
// and its members, the Invoicing settings in view and edit mode, the
// access page's holders, the centers' tree and a center, the schedules'
// search page with its Job column and a built-in schedule (its badge, its
// status aside and Run now, which move below lg) in view and edit mode, and
// My settings' Profile and Language & region. At each width the document
// runs right to left and never scrolls sideways, and each open popup stays
// inside the viewport. The desktop width is every other flow's. Nothing is
// saved: each edit is cancelled. The flows run nightly, in the Arabic
// project alone.

/** The widths, in CSS pixels: a phone's, a tablet's and a small laptop's. */
const WIDTHS = [390, 768, 992] as const;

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
 * Checks that an open popup lies inside the viewport's width.
 *
 * @param page - The page.
 * @param popup - The popup.
 * @param what - The popup, named in a failure.
 */
async function expectInside(page: Page, popup: Locator, what: string): Promise<void> {
  const box = (await popup.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x, `${what}'s start edge`).toBeGreaterThanOrEqual(-SLACK);
  expect(box.x + box.width, `${what}'s end edge`).toBeLessThanOrEqual(width + SLACK);
}

/**
 * Opens a grid cell's popup with F2 in view mode, checks it lies inside the
 * viewport, and closes it.
 *
 * @param page - The page.
 * @param cell - The cell.
 * @param what - The popup, named in a failure.
 */
async function checkPopup(page: Page, cell: Locator, what: string): Promise<void> {
  await cell.click();
  await page.keyboard.press('F2');
  const popup = page.locator('[data-tm-popup]');
  await expect(popup).toBeVisible();
  await expectInside(page, popup, what);
  await expectFits(page, `the page with ${what} open`);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
}

test.describe('the stock admin pages right to left at narrow widths', () => {
  test.beforeEach(({ lang }) => {
    test.skip(lang !== 'ar', 'The right-to-left widths are the Arabic project’s alone.');
  });

  for (const width of WIDTHS) {
    test(`users, a role, the settings, access, centers, schedules and My settings fit ${width} px @nightly`, async ({
      page,
      cast,
    }) => {
      // Every family's pages, one after another, under one sign-in.
      test.slow();
      await page.setViewportSize({ width, height: HEIGHT });
      const client = await openTenant(page, cast.admin);

      // --- Users: the search page, then the New user with its memberships' Period pane ---
      await page.goto('/1/users');
      await expect(page.locator('[role="row"]').nth(1)).toBeVisible();
      await expectFits(page, "the users' search page");
      const [user] = await firstRow(page, client, 'users', 'Id', "Email = 'new-user@example.com'");
      await page.goto(`/1/users/${String(user)}`);
      await landed(page);
      const memberships = page.locator('tm-user-memberships [role="row"]');
      await expect(memberships.nth(1)).toBeVisible();
      await expectFits(page, 'the New user');
      await checkPopup(
        page,
        memberships.nth(1).locator('[role="gridcell"]').nth(1),
        "a membership's Period pane",
      );

      // --- A role: its permissions with a Filter cell's popup, then its members ---
      const [role] = await firstRow(page, client, 'roles', 'Id', "Code = 'Sales'");
      await page.goto(`/1/roles/${String(role)}`);
      await landed(page);
      const permissions = page.locator('tm-role-permissions [role="row"]');
      await expect(permissions.nth(1)).toBeVisible();
      await expectFits(page, 'the Sales role');
      await checkPopup(
        page,
        await permissionCell(permissions.nth(1), 'filter'),
        "a Filter cell's popup",
      );
      await page.getByRole('tab').nth(1).click();
      await expect(page.locator('tm-role-members')).toBeVisible();
      await expectFits(page, "the role's members");

      // --- The Invoicing settings, in view mode, then in edit mode, cancelled unchanged ---
      await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
      await expect(page.locator('.acme-invoicing-tab__preview')).toBeVisible();
      await expectFits(page, 'the Invoicing settings');
      await page.locator(DETAILS.edit).click();
      await expect(page.locator(DETAILS.save)).toBeVisible();
      await expectFits(page, 'the Invoicing settings in edit mode');
      await page.locator(DETAILS.cancel).click();
      await expect(page.locator(DETAILS.edit)).toBeVisible();

      // --- The access page: who may save sales invoices ---
      await page.goto('/1/access?resource=acme.SalesInvoice&action=Save');
      await expect(page.locator('a.tm-access-page-body__name').first()).toBeVisible();
      await expectFits(page, 'the access page');

      // --- Centers: the tree, then the group's own page ---
      await page.goto('/1/centers');
      await expect(page.locator('tm-search-host').getByRole('treegrid')).toBeVisible();
      await expectFits(page, "the centers' tree");
      const [center] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
      await page.goto(`/1/centers/${String(center)}`);
      await landed(page);
      await expectFits(page, 'a center');

      // --- Schedules: the search page with its Job column (cards below md), then the notification retention built-in ---
      await page.goto('/1/schedules');
      await expect(page.locator('[role="row"]').nth(1)).toBeVisible();
      await expectFits(page, "the schedules' search page");
      await page.goto('/1/schedules/2');
      await landed(page);
      await expect(page.locator('[data-tm-schedule-built-in]')).toBeVisible();
      await expect(page.locator('tm-schedule-status')).toBeVisible();
      await expectFits(page, 'a built-in schedule');
      await page.locator(DETAILS.edit).click();
      await expect(page.locator(DETAILS.save)).toBeVisible();
      await expectFits(page, 'a built-in schedule in edit mode');
      await page.locator(DETAILS.cancel).click();
      await expect(page.locator(DETAILS.edit)).toBeVisible();

      // --- My settings: Profile, then Language & region with its values ---
      await page.goto('/1/me/profile');
      await expect(page.locator(DETAILS.edit)).toBeVisible();
      await expectFits(page, 'My settings, Profile');
      await page.goto('/1/me/region');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('tm-region-field [role="combobox"]')).not.toHaveText('');
      await expectFits(page, 'My settings, Language & region');
    });
  }
});
