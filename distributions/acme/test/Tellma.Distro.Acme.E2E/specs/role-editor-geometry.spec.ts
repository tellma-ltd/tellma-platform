// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Page } from '@playwright/test';

import { expect, test } from '../support/acme';
import { DETAILS, firstRow, landed, openTenant } from '../support/details';

// The permissions editor's stable layout (spec 0032 §5.3, §14): the grid and
// its rows keep their boxes from the page's load through Edit, typing in a
// Filter cell's popup, a save the server refuses with a 422 on a row's
// filter, and Cancel back to the stored role. The popup takes no layout
// space and a row's error shows on its status marker, so no row grows. The
// flow runs on the sample Sales role. The server never sees the save: the
// flow answers it with the 422 itself, so the role never changes. Each box
// is read relative to the grid's top-start corner, so the error summary
// above the layout may move the grid but never a row within it. The
// pull-request tier runs it at 1440 px, the nightly tier at 390 px too.

/** Each width, and whether the nightly tier alone runs it. */
const WIDTHS = [
  { width: 1440, tag: '' },
  { width: 390, tag: ' @nightly' },
] as const;

/**
 * Whether a request is a role's save, which the context answers itself.
 *
 * @param url - The request's address.
 * @returns Whether its path ends with the save's.
 */
function isSave(url: URL): boolean {
  return url.pathname.endsWith('/roles/save');
}

/**
 * The boxes of the grid and its rows, each relative to the grid's top-start corner.
 *
 * @param page - The page.
 * @returns One `x,y,width,height` line for the grid, then one per row, rounded to the pixel.
 */
function gridBoxes(page: Page): Promise<string[]> {
  return page.locator('tm-role-permissions [role="grid"]').evaluate((grid) => {
    const origin = grid.getBoundingClientRect();
    return [grid, ...grid.querySelectorAll('[role="row"]')].map((element) => {
      const box = element.getBoundingClientRect();
      return [box.x - origin.x, box.y - origin.y, box.width, box.height]
        .map((value) => Math.round(value))
        .join(',');
    });
  });
}

test.describe('role editor geometry', () => {
  for (const { width, tag } of WIDTHS) {
    test(`the permissions keep their boxes through Edit, a popup, a 422 and Cancel at ${width} px${tag}`, async ({
      page,
      cast,
      text,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const client = await openTenant(page, cast.admin);
      const [role] = await firstRow(page, client, 'roles', 'Id', "Code = 'Sales'");
      await page.goto(`/1/roles/${String(role)}`);
      await landed(page);
      const rows = page.locator('tm-role-permissions [role="row"]');
      await expect(rows.nth(1)).toBeVisible();
      const loaded = await gridBoxes(page);

      // --- Edit: the placeholder row joins the end, and every other box stays ---
      await page.locator(DETAILS.edit).click();
      await expect(page.locator(DETAILS.save)).toBeVisible();
      const editing = await gridBoxes(page);
      expect(editing.slice(1, loaded.length), 'the rows after Edit').toEqual(loaded.slice(1));

      // --- Typing in the first row's Filter popup, then Escape ---
      await rows.nth(1).locator('[role="gridcell"]').nth(3).click();
      await page.keyboard.press('F2');
      const editor = page.locator('[data-tm-popup] textarea.tm-expression-editor__input');
      await expect(editor).toBeFocused();
      await page.keyboard.type(' and Name1 <> null');
      expect(await gridBoxes(page), 'with the popup open').toEqual(editing);
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-tm-popup]')).toBeHidden();

      // --- A save the server refuses, with the error on the first row's filter ---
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
                path: 'entities[0].permissions[0].filter',
                code: 'E2E.Refused',
                message: 'No field is named Nmae.',
              },
            ],
          }),
        }),
      );
      await page.locator('[data-tm-field="Name"] input').first().press('End');
      await page.keyboard.type(' ');
      await page.locator(DETAILS.save).click();
      await expect(page.locator('tm-details-summary')).toBeVisible();
      expect(await gridBoxes(page), 'after a 422').toEqual(editing);

      // --- Cancel, back to the stored role ---
      await page.context().unroute(isSave);
      await page.locator(DETAILS.cancel).click();
      await page.getByRole('alertdialog').getByRole('button', { name: text.discard }).click();
      await expect(page.locator(DETAILS.edit)).toBeVisible();
      expect(await gridBoxes(page), 'after Cancel').toEqual(loaded);
    });
  }
});
