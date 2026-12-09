// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { ACME_TENANTS, expect, test } from '../support/acme';
import { DETAILS, openTenant } from '../support/details';

// The settings page's stable layout (spec 0032 §7.4, §14): a setting's
// field keeps its box from the page's load through Edit, typing in a
// picker's popup, a save the server refuses with a 422 on the field, and a
// reset to the default. The Default chip and the Reset button reserve their
// boxes in both modes, a popup takes no layout space, and an error shows in
// the field's own popover. The flow runs on the Sales tab, whose default
// currency is a picker and whose customer types are chips. The server never
// sees the save: the flow answers it with the 422 itself, so no stored
// setting changes. Each box is read relative to the tab's first field, so
// the error summary above the tabs may move the panel but never a field
// within it. The pull-request tier runs it at 1440 px, the nightly tier at
// 390 px too.

/** Each width, and whether the nightly tier alone runs it. */
const WIDTHS = [
  { width: 1440, tag: '' },
  { width: 390, tag: ' @nightly' },
] as const;

/**
 * Whether a request is the settings' save, which the context answers itself.
 *
 * @param url - The request's address.
 * @returns Whether its path ends with the save's.
 */
function isSave(url: URL): boolean {
  return url.pathname.endsWith('/settings/save');
}

/** The key the flow edits and the 422 names. */
const CURRENCY = 'acme.sales.defaultCurrencyId';

/**
 * The boxes of the tab's fields, each relative to the first field's top-start corner.
 *
 * @param page - The page.
 * @returns One `x,y,width,height` line per field, rounded to the pixel.
 */
function fieldBoxes(page: Page): Promise<string[]> {
  return page.locator('[role="tabpanel"] [data-tm-setting]').evaluateAll((fields) => {
    const origin = fields[0]!.getBoundingClientRect();
    return fields.map((field) => {
      const box = field.getBoundingClientRect();
      return [box.x - origin.x, box.y - origin.y, box.width, box.height]
        .map((value) => Math.round(value))
        .join(',');
    });
  });
}

test.describe('settings geometry', () => {
  for (const { width, tag } of WIDTHS) {
    test(`a field keeps its box through Edit, a popup, a 422 and a reset at ${width} px${tag}`, async ({
      page,
      cast,
      text,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openTenant(page, cast.admin);
      await page.goto(`/${ACME_TENANTS.sandbox}/settings/sales`);
      const field = page.locator(`[data-tm-setting="${CURRENCY}"]`);
      await expect(field).toBeVisible();
      await expect(page.locator('[role="tabpanel"] tm-skeleton')).toHaveCount(0);
      const loaded = await fieldBoxes(page);

      // --- Edit ---
      await page.locator(DETAILS.edit).click();
      await expect(page.locator(DETAILS.save)).toBeVisible();
      expect(await fieldBoxes(page), 'after Edit').toEqual(loaded);

      // --- Typing in the picker's popup, then a pick ---
      const input = field.getByRole('combobox');
      await input.click();
      await input.pressSequentially('U');
      const option = page.getByRole('option').first();
      await expect(option).toBeVisible();
      expect(await fieldBoxes(page), 'with the popup open').toEqual(loaded);
      await option.click();
      await expect(page.getByRole('listbox')).toHaveCount(0);
      expect(await fieldBoxes(page), 'after the pick').toEqual(loaded);

      // --- A save the server refuses, with the error on the field ---
      await page.context().route(isSave, (route) =>
        route.fulfill({
          status: 422,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            type: 'about:blank',
            title: 'The request has errors',
            status: 422,
            code: 'validation',
            instance: 'e2e-geometry',
            errors: [
              {
                path: `entries.${CURRENCY}`,
                code: 'E2E.Refused',
                message: 'This currency is refused.',
              },
            ],
          }),
        }),
      );
      await page.locator(DETAILS.save).click();
      await expect(page.locator('tm-details-summary')).toBeVisible();
      expect(await fieldBoxes(page), 'after a 422').toEqual(loaded);

      // --- Reset to the default ---
      const reset = field.locator('.tm-setting-field__reset-button');
      await reset.click();
      await expect(reset).not.toHaveClass(/tm-setting-field__reset-button--shown/);
      expect(await fieldBoxes(page), 'after a reset').toEqual(loaded);

      // --- Cancel, leaving the stored settings as they were ---
      await page.context().unroute(isSave);
      await page.locator(DETAILS.cancel).click();
      const discard = page.getByRole('alertdialog').getByRole('button', { name: text.discard });
      // Whether a change is left to discard depends on the stored default currency, which other
      // flows move, and the confirm opens after the click: wait for one of the two outcomes first.
      await expect(page.locator(DETAILS.edit).or(discard)).toBeVisible();
      if (await discard.isVisible()) {
        await discard.click();
      }
      await expect(page.locator(DETAILS.edit)).toBeVisible();
    });
  }
});
