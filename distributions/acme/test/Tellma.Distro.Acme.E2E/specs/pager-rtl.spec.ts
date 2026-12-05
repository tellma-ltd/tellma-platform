// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { gridRows, settleRead, tiles } from '../support/search';

// The pager in either direction (spec 0030 §14, §19): its chevrons mirror in
// right-to-left text, so Next points to the inline end and sits there, and
// the paging status reads left to right in both, inside an isolate of its
// own. Next reads the next page in both. The Arabic project runs it right
// to left, the English one left to right; at the widest width and the
// narrowest.

/** The transform a mirrored glyph's drawing takes, as computed. */
const MIRRORED = 'matrix(-1, 0, 0, 1, 0, 0)';

/**
 * The computed transform of a button's glyph drawing.
 *
 * @param button - The button.
 * @returns The transform, `none` when the glyph is drawn as it is.
 */
function glyphTransform(button: Locator): Promise<string> {
  return button.locator('.tm-icon__svg').evaluate((svg) => getComputedStyle(svg).transform);
}

test.describe('pager in either direction', () => {
  for (const width of [1440, 390] as const) {
    // Quarantined: chunk-*.js ERR_ABORTED at boot, then the offline view; Linux runner, chromium.
    test(`its chevrons point along the line, its status reads left to right, and Next pages (${width}) @quarantine`, async ({
      page,
      lang,
      cast,
    }) => {
      const rtl = lang === 'ar';
      await page.setViewportSize({ width, height: 800 });
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await settleRead(page, 'customers', () => page.goto('/1/customers'));
      await expect(gridRows(page).or(tiles(page)).first()).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', rtl ? 'rtl' : 'ltr');

      // --- The chevrons: mirrored right to left, so Next is at the inline end and points to it ---
      const previous = page.locator('tm-search-host tm-pager .tm-pager__previous');
      const next = page.locator('tm-search-host tm-pager .tm-pager__next');
      expect(await glyphTransform(previous)).toBe(rtl ? MIRRORED : 'none');
      expect(await glyphTransform(next)).toBe(rtl ? MIRRORED : 'none');
      const before = (await previous.boundingBox())!;
      const after = (await next.boundingBox())!;
      if (rtl) {
        expect(after.x, 'Next is left of Previous').toBeLessThan(before.x);
      } else {
        expect(after.x, 'Next is right of Previous').toBeGreaterThan(before.x);
      }

      // --- The status: a left-to-right isolate in either direction ---
      const fraction = page.locator('tm-search-host tm-pager .tm-pager__fraction');
      await expect(fraction).toHaveAttribute('dir', 'ltr');
      expect(await fraction.evaluate((element) => getComputedStyle(element).direction)).toBe('ltr');
      const first = await fraction.innerText();

      // --- Next reads the second page, and the status follows ---
      await settleRead(page, 'customers', () => next.click());
      await expect(page).toHaveURL(/[?&]page=2(&|$)/);
      await expect(fraction).not.toHaveText(first);
    });
  }
});
