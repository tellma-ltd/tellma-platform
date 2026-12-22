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
// the field's own popover. The flow runs on the Sales section, whose default
// currency is a picker and whose customer types are chips. The server never
// sees the save: the flow answers it with the 422 itself, so no stored
// setting changes. Each box is read relative to the section's first field,
// so the error summary above the cards may move them but never a field
// within one. The pull-request tier runs it at 1440 px, the nightly tier at
// 390 px too. Then the look of the fields a setting draws itself: Invoicing's
// prefix wears the box every other field has, its digits start at the edge
// they start at in view mode, Edit stays on the section, and General in edit
// mode scrolls in its own band alone, the document never.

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

/** The section the geometry flow runs on. */
const SECTION = '[data-tm-settings-section="sales"]';

/** The key the flow edits and the 422 names. */
const CURRENCY = 'acme.sales.defaultCurrencyId';

/**
 * The boxes of the section's fields, each relative to the first field's top-start corner.
 *
 * @param page - The page.
 * @returns One `x,y,width,height` line per field, rounded to the pixel.
 */
function fieldBoxes(page: Page): Promise<string[]> {
  return page.locator(`${SECTION} [data-tm-setting]`).evaluateAll((fields) => {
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
      await expect(page.locator(`${SECTION} tm-skeleton`)).toHaveCount(0);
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

  test("Edit stays on Invoicing, whose prefix wears the app's field box and whose digits keep their edge", async ({
    page,
    cast,
  }) => {
    await openTenant(page, cast.admin);
    await page.goto(`/${ACME_TENANTS.sandbox}/settings/general`);
    await expect(page.locator(DETAILS.edit)).toBeEnabled();
    await page.locator('.tm-section-nav__link[href$="/settings/invoicing"]').click();
    const padding = page.locator('[data-tm-setting="acme.invoicing.padding"]');
    await expect(padding).toBeVisible();

    /** Which edge of the digits' field their text starts at: the nearer one. */
    const edge = (): Promise<string> =>
      padding.evaluate((field) => {
        const input = field.querySelector('input');
        if (input !== null) {
          return getComputedStyle(input).textAlign;
        }
        const box = field.querySelector('.tm-setting-field__box')!;
        // The text alone: an element around it may fill the box, whose two edges are then equally near.
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, (node) =>
          node.textContent!.trim() === '' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
        );
        const range = document.createRange();
        range.selectNodeContents(walker.nextNode()!);
        const text = range.getBoundingClientRect();
        const around = box.getBoundingClientRect();
        return text.left - around.left <= around.right - text.right ? 'left' : 'right';
      });
    const viewed = await edge();

    // --- Edit: the section stays, and its first field takes focus ---
    await page.locator(DETAILS.edit).click();
    const prefix = page.locator('[data-tm-setting="acme.invoicing.prefix"] input');
    await expect(prefix).toBeFocused();
    await expect(page).toHaveURL(/\/settings\/invoicing$/);
    expect(await edge(), "the digits' edge in edit mode").toBe(viewed);

    // --- The prefix's box is the one the digits' form field draws ---
    const chrome = (selector: string): Promise<Record<string, string>> =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            height: `${Math.round(element.getBoundingClientRect().height)}px`,
            radius: style.borderRadius,
            border: `${style.borderTopStyle} ${style.borderTopWidth}`,
          };
        });
    expect(await chrome('[data-tm-setting="acme.invoicing.prefix"] input')).toEqual(
      await chrome('[data-tm-setting="acme.invoicing.padding"] .tm-form-field__box'),
    );
    await page.locator(DETAILS.cancel).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
  });

  test('General in edit mode scrolls in its own band, and the document has nothing to scroll', async ({
    page,
    cast,
  }) => {
    // Short enough for the cards to outgrow the band.
    await page.setViewportSize({ width: 1280, height: 520 });
    await openTenant(page, cast.admin);
    await page.goto(`/${ACME_TENANTS.sandbox}/settings/general`);
    await expect(page.locator(DETAILS.edit)).toBeEnabled();
    await page.locator(DETAILS.edit).click();
    await expect(page.locator('[data-tm-settings-section="general"] input').first()).toBeVisible();

    /** How far the document and the band each scroll. */
    const spare = await page.evaluate(() => {
      const band = document.querySelector('.tm-details__band')!;
      const root = document.documentElement;
      return {
        document: root.scrollHeight - root.clientHeight,
        band: band.scrollHeight - band.clientHeight,
      };
    });
    expect(spare.document).toBe(0);
    expect(spare.band).toBeGreaterThan(0);
    await page.locator(DETAILS.cancel).click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
  });
});
