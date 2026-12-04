// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator } from '@playwright/test';

import { expect, test } from '../support/acme';
import { DETAILS, DETAILS_TEXT, landed, openTenant } from '../support/details';
import { BIDI_CONTROLS } from '../support/entity';
import { gridRows, settleRead } from '../support/search';

// The details page in either direction (spec 0031 §5.1, §5.2, §6.7, §18;
// spec 0024 §7.9): the aside sits at the inline end, the pager's chevrons
// mirror right to left so Next points along the line, the pager's "52 / 293"
// reads left to right in an isolate of its own, and the title's display
// name carries no bidi control characters. The Arabic project runs it right
// to left, the English one left to right.

/** The computed transform of a horizontally mirrored glyph. */
const MIRRORED = 'matrix(-1, 0, 0, 1, 0, 0)';

/**
 * The computed transform of a button's glyph.
 *
 * @param button - The button.
 * @returns The transform.
 */
function glyphTransform(button: Locator): Promise<string> {
  return button.locator('.tm-icon__svg').evaluate((svg) => getComputedStyle(svg).transform);
}

test.describe('details in either direction', () => {
  test("the aside at the inline end, the pager's chevrons and status, and a title with no bidi controls", async ({
    page,
    cast,
    lang,
  }) => {
    const rtl = lang === 'ar';
    await page.setViewportSize({ width: 1440, height: 900 });
    await openTenant(page, cast.admin);
    await expect(page.locator('html')).toHaveAttribute('dir', rtl ? 'rtl' : 'ltr');

    // --- An invoice opened from its search page, so the pager shows ---
    await settleRead(page, 'sales-invoices', () => page.goto('/1/sales-invoices?view=grid'));
    // A click on its cell makes the row the grid's active one; Enter opens it.
    await gridRows(page).nth(1).locator('[role="gridcell"][data-col="0"]').click();
    await page.keyboard.press('Enter');
    await expect(page.locator(DETAILS.next)).toBeVisible();
    await landed(page);

    // --- Acme's own parts: the promoted Close on the toolbar, and the aside under its heading ---
    const words = DETAILS_TEXT[lang];
    await expect(page.getByRole('button', { name: words.close, exact: true })).toBeVisible();
    await expect(page.locator(`${DETAILS.aside} h2`)).toHaveText(words.related);

    // --- The aside: at the inline end of the main column ---
    await expect(page.locator(DETAILS.aside)).toBeVisible();
    const main = (await page.locator('.tm-details__main').boundingBox())!;
    const aside = (await page.locator(DETAILS.aside).boundingBox())!;
    if (rtl) {
      expect(aside.x + aside.width, 'the aside is left of the main column').toBeLessThanOrEqual(
        main.x + 1,
      );
    } else {
      expect(aside.x, 'the aside is right of the main column').toBeGreaterThanOrEqual(
        main.x + main.width - 1,
      );
    }

    // --- The chevrons: mirrored right to left, so Next is at the inline end and points to it ---
    const previous = page.locator(DETAILS.previous);
    const next = page.locator(DETAILS.next);
    expect(await glyphTransform(previous)).toBe(rtl ? MIRRORED : 'none');
    expect(await glyphTransform(next)).toBe(rtl ? MIRRORED : 'none');
    const before = (await previous.boundingBox())!;
    const after = (await next.boundingBox())!;
    if (rtl) {
      expect(after.x, 'Next is left of Previous').toBeLessThan(before.x);
    } else {
      expect(after.x, 'Next is right of Previous').toBeGreaterThan(before.x);
    }

    // --- The status: "2 / 20" in a left-to-right isolate, in either direction ---
    const fraction = page.locator(DETAILS.fraction);
    await expect(fraction).toHaveAttribute('dir', 'ltr');
    expect(await fraction.evaluate((element) => getComputedStyle(element).direction)).toBe('ltr');
    // Arabic writes the numbers in Arabic-Indic digits.
    await expect(fraction).toHaveText(rtl ? /^٢ \/ [٠-٩]+$/u : /^2 \/ \d+$/u);

    // --- The title: the display name with no bidi control characters ---
    const title = (await page.locator(DETAILS.title).textContent()) ?? '';
    expect(title.trim()).not.toBe('');
    expect(title).not.toMatch(BIDI_CONTROLS);
  });
});
