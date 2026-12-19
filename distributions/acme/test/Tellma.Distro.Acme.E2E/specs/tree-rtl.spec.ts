// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, tmStoredDocs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import { readsBeforeBarrier, recordEntityReads } from '../support/entity';
import { SEARCH_TEXT, isRead, pressUntilFocused, searchField, settleRead } from '../support/search';

// The centers' tree in either direction (spec 0030 §16, §19): a collapsed
// node's twisty points along the line, mirrored in right-to-left text, and
// a level's indent sits at the inline start; Alt+ArrowRight expands and
// Alt+ArrowLeft collapses in both directions, and Up and Down never mirror.
// A search shows its matches as a tree, their ancestors muted as context,
// with a legend that says so in words. An expansion is remembered for the
// sign-in session (spec 0030 §16.2, §16.3), so a second tab opens the same
// tree in one call. The Arabic project runs it right to left, the English
// one left to right.

/** The transform a mirrored glyph's drawing takes, as computed. */
const MIRRORED = 'matrix(-1, 0, 0, 1, 0, 0)';

/**
 * The centers' tree grid.
 *
 * @param page - The page.
 * @returns Its locator.
 */
function treeGrid(page: Page): Locator {
  return page.locator('tm-search-host').getByRole('treegrid');
}

/**
 * The tree grid's rows of a level.
 *
 * @param page - The page.
 * @param level - The level, 1 for the roots.
 * @returns Their locator.
 */
function rowsAt(page: Page, level: number): Locator {
  return treeGrid(page).locator(`[role="row"][aria-level="${level}"]`);
}

test.describe('tree in either direction', () => {
  test.beforeEach(async ({ page, cast }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
  });

  test('the twisty points along the line, the indent sits at the inline start, and the keys never mirror', async ({
    page,
    lang,
  }) => {
    const rtl = lang === 'ar';
    await settleRead(page, 'centers', () => page.goto('/1/centers'));
    const root = rowsAt(page, 1);
    await expect(root).toHaveCount(1);
    await expect(root).toHaveAttribute('aria-expanded', 'false');

    // --- The collapsed twisty: mirrored right to left, so it points to the inline end ---
    const glyph = root.locator('[data-tm-expander] .tm-icon__svg');
    expect(await glyph.evaluate((svg) => getComputedStyle(svg).transform)).toBe(
      rtl ? MIRRORED : 'none',
    );

    // --- Alt+ArrowRight expands in either direction, from the root's highlight in the grid ---
    await searchField(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(root).toHaveClass(/tm-grid__row--active/);
    await pressUntilFocused(page, 'Tab', 'tm-search-host .tm-grid');
    await settleRead(page, 'centers', () => page.keyboard.press('Alt+ArrowRight'));
    await expect(root).toHaveAttribute('aria-expanded', 'true');
    const child = rowsAt(page, 2).filter({ hasText: 'BU-RTL' }).first();
    await expect(child).toBeVisible();

    // --- The child's twisty sits one indent further from the inline start ---
    const rootTwisty = (await root.locator('[data-tm-expander]').boundingBox())!;
    const childTwisty = (await child.locator('[data-tm-expander]').boundingBox())!;
    if (rtl) {
      expect(childTwisty.x + childTwisty.width).toBeLessThan(rootTwisty.x + rootTwisty.width);
    } else {
      expect(childTwisty.x).toBeGreaterThan(rootTwisty.x);
    }

    // --- Down and Up move the highlight by rows in either direction ---
    await page.keyboard.press('ArrowDown');
    await expect(rowsAt(page, 2).first()).toHaveClass(/tm-grid__row--active/);
    await page.keyboard.press('ArrowUp');
    await expect(root).toHaveClass(/tm-grid__row--active/);

    // --- Alt+ArrowLeft collapses in either direction ---
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(root).toHaveAttribute('aria-expanded', 'false');
    await expect(rowsAt(page, 2)).toHaveCount(0);
  });

  test('a search shows its match under its ancestors, muted as context, with a legend in words', async ({
    page,
    lang,
  }) => {
    await settleRead(page, 'centers', () => page.goto('/1/centers?q=SL-RTL-JED'));

    // --- The match at the fourth level, under the group, Retail and the Jeddah stores ---
    const rows = treeGrid(page).locator('[role="row"][aria-level]');
    await expect(rows).toHaveCount(4);
    await expect(rowsAt(page, 4)).toContainText('SL-RTL-JED');
    await expect(rowsAt(page, 4)).not.toHaveClass(/tm-grid__row--muted/);
    for (const [level, code] of [
      [1, 'ACME'],
      [2, 'BU-RTL'],
      [3, 'BU-RTL-JED'],
    ] as const) {
      await expect(rowsAt(page, level)).toContainText(code);
      await expect(rowsAt(page, level)).toHaveClass(/tm-grid__row--muted/);
    }

    // --- The legend says what the muted rows are, so the cue is never the colour alone ---
    await expect(page.locator('tm-search-host [data-tm-tree-legend]')).toHaveText(
      SEARCH_TEXT[lang].contextLegend,
    );
  });

  // Quarantined: tm-boot.js ERR_ABORTED boot stall on the Linux runner, seen in chromium-ar.
  test('a second tab opens the tree as the first left it expanded, in one call @quarantine', async ({
    page,
  }) => {
    await settleRead(page, 'centers', () => page.goto('/1/centers'));
    const root = rowsAt(page, 1);
    await expect(root).toHaveAttribute('aria-expanded', 'false');

    // --- The first tab expands the root; its read names the root's id ---
    const expand = page.waitForRequest((request) => isRead(new URL(request.url()), 'centers'));
    await settleRead(page, 'centers', () => root.locator('[data-tm-expander]').click());
    const parentIds = ((await expand).postDataJSON() as { parentIds?: unknown[] }).parentIds;
    expect(parentIds, "the root's id").toHaveLength(1);
    await expect(rowsAt(page, 2).filter({ hasText: 'BU-RTL' }).first()).toBeVisible();
    // The expansion is written to the store a moment after the change.
    await expect
      .poll(async () =>
        (await tmStoredDocs(page)).some(([, name]) => name.startsWith('tree:/1/centers')),
      )
      .toBe(true);

    // --- The second tab: one read of the roots and the remembered children, and no other ---
    const reads = recordEntityReads(page);
    const second = await page.context().newPage();
    const bodies: unknown[] = [];
    second.on('request', (request) => {
      if (isRead(new URL(request.url()), 'centers')) {
        bodies.push(request.postDataJSON());
      }
    });
    await settleRead(second, 'centers', () => second.goto('/1/centers'));
    await expect(rowsAt(second, 1)).toHaveAttribute('aria-expanded', 'true');
    await expect(rowsAt(second, 2).filter({ hasText: 'BU-RTL' }).first()).toBeVisible();
    const centers = (await readsBeforeBarrier(second, reads)).filter((path) =>
      isRead(new URL(path, 'https://e2e.invalid'), 'centers'),
    );
    expect(centers, 'one call').toHaveLength(1);
    expect(centers[0]).toMatch(/\/centers\/get-by-parent-ids$/);
    expect(bodies).toEqual([
      expect.objectContaining({
        includeRoots: true,
        parentIds: expect.arrayContaining(parentIds!),
      }),
    ]);
    await second.close();
  });
});
