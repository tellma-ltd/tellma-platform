// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page, type Route } from '@playwright/test';
import { expectNoAxeViolations, signInAs } from '@tellma/core-testing/e2e';

import { ACME_PRINCIPALS, expect, test } from '../support/acme';
import {
  customerId,
  DETAILS,
  DETAILS_CUSTOMERS,
  DETAILS_TEXT,
  enterEdit,
  field,
  invoiceId,
  landed,
  openTenant,
} from '../support/details';
import { animationsFinished } from '../support/entity';
import { chooseMenuItem } from '../support/search';

// The details page under axe (spec 0031 §17, §18 WCAG AA): in the light and
// the dark theme, and in each project's direction, the page passes in view
// mode with its tabs, cards and aside; while loading and refreshing; in edit
// mode; with a failed Save's summary expanded and collapsed; in its error
// state; with every dialog it opens (Discard
// changes, the leave guard, the delete confirmation, the concurrency and
// deleted-record dialogs, and an entity action's generated dialog); and
// with its actions disabled, each with its reason. No flow saves: the
// dialogs that answer a save meet answers the test serves, and every edit is
// discarded.

const THEMES = ['light', 'dark'] as const;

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

/**
 * Scans the page with a dialog open, then closes it with one of its
 * buttons, or with Escape, which dismisses it without choosing.
 *
 * @param page - The page.
 * @param dialog - The open dialog.
 * @param close - The name of the button that closes it, or `Escape`.
 */
async function scanDialog(page: Page, dialog: Locator, close: string | RegExp): Promise<void> {
  await expect(dialog).toBeVisible();
  await scan(page);
  if (close === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await dialog.getByRole('button', { name: close }).click();
  }
  await expect(dialog).toBeHidden();
}

/**
 * Holds every details read of a segment at the network until released.
 *
 * @param page - The page.
 * @param segment - The entity's segment.
 * @returns Releases the held reads and stops holding.
 */
async function holdReads(page: Page, segment: string): Promise<() => Promise<void>> {
  const held: Route[] = [];
  const pattern = `**/1/api/web/${segment}/get`;
  await page.context().route(pattern, (route) => {
    held.push(route);
  });
  return async () => {
    await page.context().unroute(pattern);
    for (const route of held.splice(0)) {
      await route.continue().catch(() => undefined);
    }
  };
}

/**
 * Answers the next save of the customers with a problem of the test's.
 *
 * @param page - The page.
 * @param status - The answer's status.
 * @param code - The problem's code.
 */
async function answerSave(page: Page, status: number, code: string): Promise<void> {
  await page.context().route(
    '**/1/api/web/customers/save',
    (route) =>
      route.fulfill({
        status,
        contentType: 'application/problem+json',
        body: JSON.stringify({ status, code, title: code }),
      }),
    { times: 1 },
  );
}

test.describe('the details page under axe', () => {
  for (const theme of THEMES) {
    test.describe(theme, () => {
      test.use({ colorScheme: theme });

      test('an invoice in view mode, loading and refreshing, with its tabs, cards and aside', async ({
        page,
        cast,
        lang,
      }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const client = await openTenant(page, cast.admin);
        const id = await invoiceId(page, client, 9);

        // --- Loading, with nothing held ---
        const release = await holdReads(page, 'sales-invoices');
        await page.goto(`/1/sales-invoices/${id}`);
        await expect(page.locator(`${DETAILS.title} tm-skeleton`)).toBeVisible();
        await scan(page);
        await release();
        await landed(page);

        // --- View mode: the header card, the tabs, the aside and the collapsed audit card ---
        await expect(page.locator(`${DETAILS.aside} .acme-related-documents__list`)).toBeVisible();
        await scan(page);
        await page
          .getByRole('tab', { name: new RegExp(`^${DETAILS_TEXT[lang].attachments}`) })
          .click();
        await scan(page);

        // --- Refreshing: the bar over the held record ---
        const again = await holdReads(page, 'sales-invoices');
        await page.locator(DETAILS.refresh).click();
        await expect(page.locator(DETAILS.bar)).toBeVisible();
        await scan(page);
        await again();
        await landed(page);
      });

      test('a customer in edit mode, its failed Save, its error state and its dialogs', async ({
        page,
        cast,
        lang,
        text,
      }) => {
        const words = DETAILS_TEXT[lang];
        await page.setViewportSize({ width: 1440, height: 900 });
        const client = await openTenant(page, cast.admin);
        const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);

        // --- The error state: a customer that does not exist ---
        await page.goto('/1/customers/2147483000');
        await expect(page.locator(`${DETAILS.band} tm-error-state`)).toBeVisible();
        await scan(page);

        // --- Edit mode ---
        await page.goto(`/1/customers/${id}`);
        await landed(page);
        await enterEdit(page);
        await scan(page);

        // --- A failed Save: the summary opens expanded, then collapses ---
        const name = field(page, 'Name').locator('input').first();
        const kept = await name.inputValue();
        await name.fill('');
        await page.locator(DETAILS.save).click();
        const summary = page.locator('tm-details-summary');
        await expect(summary.locator('.tm-details-summary__list')).toBeVisible();
        await scan(page);
        await summary.locator('.tm-details-summary__toggle').click();
        await expect(summary.locator('.tm-details-summary__list')).toHaveCount(0);
        await scan(page);
        await name.fill(kept);

        // --- The concurrency and deleted-record dialogs, over answers the test serves ---
        // Each is dismissed, never answered: Overwrite would save.
        await answerSave(page, 409, 'concurrency-conflict');
        await page.locator(DETAILS.save).click();
        await scanDialog(page, page.getByRole('alertdialog'), 'Escape');
        await page.context().unroute('**/1/api/web/customers/save');
        await answerSave(page, 404, 'not-found');
        await page.locator(DETAILS.save).click();
        await scanDialog(page, page.getByRole('alertdialog'), 'Escape');
        await page.context().unroute('**/1/api/web/customers/save');

        // --- Discard changes?, over the same edit: a reload would only restore it from its draft ---
        await field(page, 'Code').locator('input').fill(`${DETAILS_CUSTOMERS[lang].geometry}-A`);
        await page.locator(DETAILS.cancel).click();
        await scanDialog(page, page.getByRole('alertdialog'), text.discard);

        // --- The leave guard, from the crumb ---
        await enterEdit(page);
        await field(page, 'Code').locator('input').fill(`${DETAILS_CUSTOMERS[lang].geometry}-B`);
        await page.locator('.tm-details__crumb').click();
        await scanDialog(page, page.getByRole('alertdialog'), words.stay);
        await page.locator(DETAILS.cancel).click();
        await page
          .getByRole('alertdialog')
          .getByRole('button', { name: text.discard, exact: true })
          .click();
        await expect(page.locator(DETAILS.edit)).toBeVisible();

        // --- The delete confirmation, cancelled ---
        await page.locator('.tm-details__actions').click();
        await chooseMenuItem(page, words.delete);
        await scanDialog(page, page.getByRole('alertdialog'), text.cancel);

        // --- An entity action's generated dialog: Set credit limit, cancelled ---
        await page.locator('.tm-details__actions').click();
        await expect(page.getByRole('menu')).toBeVisible();
        await page
          .getByRole('menuitem')
          .filter({ hasText: /credit|الائتمان/ })
          .first()
          .click();
        await scanDialog(page, page.getByRole('dialog'), text.cancel);
      });

      test('a customer whose user may not edit it, its actions disabled with their reasons', async ({
        page,
      }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        // The sales representative reads the customers but saves none.
        await signInAs(page, ACME_PRINCIPALS.sales);
        await page.goto('/1/customers');
        await page
          .locator('tm-search-host [role="row"][data-tm-row], tm-search-host .tm-grid [role="row"]')
          .nth(1)
          .click();
        await landed(page);
        await expect(page.locator(DETAILS.edit)).toHaveAttribute('aria-disabled', 'true');
        await scan(page);
      });
    });
  }
});
