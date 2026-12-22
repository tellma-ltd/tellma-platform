// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { expect, test } from '../support/acme';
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
import { SEARCH_WIDTHS } from '../support/search';
import { type Box, boxes } from '../support/shell';

// The details page's stable layout (spec 0031 §5, §6, §8.4, §18): the title
// row, the toolbar's trailing group, every field and the contacts grid keep
// their boxes from the record's load through Edit, typing, adding a
// contact and Cancel, and a failed Save's summary, which takes a row of its
// own over the band, moves what is under the header down by its height and
// nothing else, until Cancel; and at 390, 768, 992
// and 1440 px the invoice page fits the width, with its aside a column at
// the inline end once the details band is 992 px wide (a container query, so
// the shell's navigation counts) and a card after the main cards below it. The
// flows never save, so the geometry flow's customer stays as it was.

/** The parts whose boxes hold still: the title, the trailing group, every field and the grid. */
const HELD = `${DETAILS.title}, [tmPageToolbarEnd], [data-tm-field], tm-child-grid`;

/**
 * Checks that every held part is where the baseline had it.
 *
 * @param page - The page.
 * @param baseline - The boxes on load.
 * @param state - The state measured, for the report.
 */
async function held(
  page: Page,
  baseline: Readonly<Record<string, Box>>,
  state: string,
): Promise<void> {
  expect(await boxes(page, HELD), state).toEqual(baseline);
}

/**
 * The baseline as it stands under the error summary's row: the parts in the
 * band are lower by the row's height, and the header's are where they were.
 *
 * @param page - The page, showing the summary.
 * @param baseline - The boxes on load.
 * @returns The boxes to expect.
 */
async function underSummary(
  page: Page,
  baseline: Readonly<Record<string, Box>>,
): Promise<Readonly<Record<string, Box>>> {
  const row = (await page.locator('.tm-details__strip').boundingBox())!;
  return Object.fromEntries(
    Object.entries(baseline).map(([part, box]) => [
      part,
      box.y >= Math.floor(row.y) ? { ...box, y: box.y + Math.round(row.height) } : box,
    ]),
  );
}

test.describe('details geometry', () => {
  test("the title row, the trailing group, the fields and the grid hold still from load through Cancel, but for the error summary's row", async ({
    page,
    cast,
    lang,
    text,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const client = await openTenant(page, cast.editor);
    const id = await customerId(page, client, DETAILS_CUSTOMERS[lang].geometry);
    await page.goto(`/1/customers/${id}`);
    await landed(page);
    await expect(page.locator('tm-child-grid [role="row"]').first()).toBeVisible();
    const baseline = await boxes(page, HELD);

    // --- Edit, then typing ---
    await enterEdit(page);
    await expect(page.locator('tm-child-grid .tm-grid__row--placeholder')).toBeVisible();
    await held(page, baseline, 'Edit');
    const code = field(page, 'Code').locator('input');
    const original = await code.inputValue();
    await code.fill(`${original}-G`);
    await held(page, baseline, 'typing');

    // --- A contact added on the placeholder row ---
    await page
      .locator('tm-child-grid .tm-grid__row--placeholder [role="gridcell"]')
      .first()
      .click();
    await page.keyboard.type('Geometry Contact');
    await page.keyboard.press('Enter');
    await held(page, baseline, 'adding a row');

    // --- A failed Save: the name cleared, so the client refuses it and the summary shows ---
    const name = field(page, 'Name').locator('input').first();
    const kept = await name.inputValue();
    await name.fill('');
    await page.locator(DETAILS.save).click();
    await expect(page.locator('tm-details-summary')).toBeVisible();
    const lowered = await underSummary(page, baseline);
    await held(page, lowered, 'a failed Save');

    // --- The field fixed: the summary's item says so ---
    await name.fill(kept);
    await expect(page.locator('tm-details-summary .tm-details-summary__fixed')).toContainText(
      DETAILS_TEXT[lang].fixed,
    );
    await held(page, lowered, 'fixing the field');

    // --- Cancel discards the edit ---
    await page.locator(DETAILS.cancel).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: text.discard, exact: true })
      .click();
    await expect(page.locator(DETAILS.edit)).toBeVisible();
    await landed(page);
    await held(page, baseline, 'Cancel');
  });

  for (const width of SEARCH_WIDTHS) {
    test(`the invoice page fits ${width} px, with its aside at the inline end on a wide band and after the cards on a narrow one`, async ({
      page,
      cast,
      lang,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const client = await openTenant(page, cast.admin);
      const id = await invoiceId(page, client, 9);
      await page.goto(`/1/sales-invoices/${id}`);
      await landed(page);
      await expect(page.locator(`${DETAILS.aside} .acme-related-documents__list`)).toBeVisible();

      // --- Nothing overflows the width ---
      const overflow = await page.evaluate(
        () => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth,
      );
      expect(overflow, 'the page scrolls sideways').toBeLessThanOrEqual(0);

      // --- The aside: a column at the inline end once the band is 992 px wide, a card after the main cards below ---
      // The band's container query decides, on its content box, so the shell's navigation and the
      // band's own padding narrow it below the window.
      const band = await page.locator(DETAILS.band).evaluate((element) => {
        const style = getComputedStyle(element);
        return (
          element.clientWidth -
          parseFloat(style.paddingInlineStart) -
          parseFloat(style.paddingInlineEnd)
        );
      });
      const main = (await page.locator('.tm-details__main').boundingBox())!;
      const aside = (await page.locator(DETAILS.aside).boundingBox())!;
      if (band >= 992) {
        if (lang === 'ar') {
          expect(aside.x + aside.width, 'the aside is left of the main column').toBeLessThanOrEqual(
            main.x + 1,
          );
        } else {
          expect(aside.x, 'the aside is right of the main column').toBeGreaterThanOrEqual(
            main.x + main.width - 1,
          );
        }
      } else {
        expect(aside.y, 'the aside follows the main cards').toBeGreaterThanOrEqual(
          main.y + main.height - 1,
        );
      }

      // --- Edit and the record's title stay in view ---
      await expect(page.locator(DETAILS.title)).toBeInViewport();
      await expect(page.locator(DETAILS.edit)).toBeInViewport();
    });
  }
});
