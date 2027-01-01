// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import { animationsFinished, openColumnFilter, settleSearch } from '../support/entity';

// The column filter's fixed geometry (spec 0029 §13.3, §18 stable layout),
// on the Customers page's Credit limit column: its panel is 320 px wide and
// the filter inside keeps one width whatever its operator, and its Apply
// keeps its inline place, disabled and never hidden while the value is
// incomplete or invalid. Both projects run it, so it holds in each
// direction.

/** The panel's fixed width. */
const PANEL_WIDTH = 320;

/**
 * An element's inline box, rounded to the pixel: where it starts and how wide it is.
 *
 * @param locator - The element.
 * @returns Its inline start and width.
 */
async function inline(locator: Locator): Promise<{ x: number; width: number }> {
  const box = (await locator.boundingBox())!;
  return { x: Math.round(box.x), width: Math.round(box.width) };
}

test.describe('column filter geometry', () => {
  // The grid's and the filter's chunks load on the first visit, which the worker's install would hold.
  blockServiceWorker();

  test('keeps its width across operators, and its Apply in place, disabled while the value is incomplete or invalid', async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await settleSearch(page, 'customers', () =>
      page.goto('/1/customers?cols=Code,Name,CreditLimit'),
    );
    const panel = await openColumnFilter(page, 'CreditLimit');
    await animationsFinished(page);
    const filter = panel.locator('tm-column-filter');
    const apply = filter.locator('button[type="submit"]');

    // --- The number's default operator takes a From and To pair; empty, Apply waits ---
    const [from, to] = [filter.locator('input').nth(0), filter.locator('input').nth(1)];
    await expect(to).toBeVisible();
    await expect(apply).toBeDisabled();
    expect((await inline(panel)).width).toBe(PANEL_WIDTH);
    const width = (await inline(filter)).width;
    const resting = await inline(apply);

    // --- One end alone is incomplete; both make a value ---
    await from.fill('10');
    await expect(apply).toBeDisabled();
    await to.fill('20');
    await expect(apply).toBeEnabled();
    expect(await inline(apply), 'a complete pair').toEqual(resting);

    // --- An invalid end disables Apply, which stays where it was ---
    await from.fill('1x');
    await expect(apply).toBeDisabled();
    await expect(apply).toBeVisible();
    expect(await inline(apply), 'an invalid end').toEqual(resting);

    // --- Every other operator: one value, the same width, Apply at the same inline place ---
    const operator = filter.getByRole('combobox');
    const listbox = page.getByRole('listbox');
    // The list opens a frame or more after the click: its options are counted once it shows them.
    const openOperators = async (): Promise<void> => {
      await operator.click();
      await expect(listbox).toBeVisible();
      await expect(listbox.getByRole('option').first()).toBeVisible();
    };
    await openOperators();
    const count = await listbox.getByRole('option').count();
    expect(count).toBeGreaterThan(1);
    for (let index = 0; index < count; index++) {
      if (index > 0) {
        await openOperators();
      }
      await listbox.getByRole('option').nth(index).click();
      await expect(listbox).toBeHidden();
      await expect(apply).toBeVisible();
      expect((await inline(panel)).width, `operator ${index}`).toBe(PANEL_WIDTH);
      expect((await inline(filter)).width, `operator ${index}`).toBe(width);
      expect(await inline(apply), `operator ${index}`).toEqual(resting);
    }
  });
});
