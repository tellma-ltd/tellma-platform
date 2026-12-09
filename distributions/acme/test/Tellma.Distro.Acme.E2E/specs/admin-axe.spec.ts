// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';
import { expectNoAxeViolations } from '@tellma/core-testing/e2e';

import { ACME_TENANTS, expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';
import { animationsFinished } from '../support/entity';

// The stock admin pages under axe (spec 0032 §14, WCAG AA), in each
// project's direction: the sample New user's page with its memberships, the
// Invoicing settings tab with Acme's own body, in view and edit mode, the
// access page's holders of a permission, My settings' profile, and a center
// in Acme's own layout. The light theme runs on every pull request; the
// dark theme runs nightly. No flow saves: every edit is cancelled.

/** The themes, with the tier each runs in. */
const THEMES = [
  { theme: 'light', tag: '' },
  { theme: 'dark', tag: ' @nightly' },
] as const;

/**
 * Scans the page once its finite animations have run.
 *
 * @param page - The page.
 */
async function scan(page: Page): Promise<void> {
  // Mid-fade, a text reads as faded as it is drawn.
  await animationsFinished(page);
  await expectNoAxeViolations(page);
}

test.describe('the stock admin pages under axe', () => {
  for (const { theme, tag } of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test(`a user, the settings, the access page, my profile and a center${tag}`, async ({
        page,
        cast,
        text,
      }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const client = await openTenant(page, cast.admin);

        // --- A user with a scheduled and an ended membership ---
        const [user] = await firstRow(
          page,
          client,
          'users',
          'Id',
          "Email = 'new-user@example.com'",
        );
        await page.goto(`/1/users/${String(user)}`);
        await landed(page);
        await expect(page.locator('tm-user-memberships [role="row"]').nth(1)).toBeVisible();
        await scan(page);

        // --- The Invoicing tab, in view mode and then in edit mode, left unsaved ---
        await page.goto(`/${ACME_TENANTS.sandbox}/settings/invoicing`);
        await expect(page.locator('.acme-invoicing-tab__preview')).toBeVisible();
        await scan(page);
        await page.getByRole('button', { name: text.edit, exact: true }).click();
        await expect(page.getByRole('button', { name: text.save, exact: true })).toBeVisible();
        await scan(page);
        await page.getByRole('button', { name: text.cancel, exact: true }).click();
        await expect(page.getByRole('button', { name: text.edit, exact: true })).toBeVisible();

        // --- The access page: who may save sales invoices ---
        await page.goto('/1/access?resource=acme.SalesInvoice&action=Save');
        await expect(page.locator('a.tm-access-page-body__name').first()).toBeVisible();
        await scan(page);

        // --- My settings: the profile ---
        await page.goto('/1/me/profile');
        await expect(page.locator(DETAILS.edit)).toBeVisible();
        await scan(page);

        // --- A center, in Acme's own layout ---
        const [center] = await firstRow(page, client, 'centers', 'Id', "Code = 'ACME'");
        await page.goto(`/1/centers/${String(center)}`);
        await landed(page);
        await scan(page);
      });
    });
  }
});
