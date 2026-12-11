// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  DASHBOARD,
  type StoredDashboard,
  boxesOf,
  deleteDashboards,
  openEditor,
  placement,
  saveSalesOverview,
  tilesSettled,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { REPORT_TEXT } from '../support/reports';

// The Sales overview's key flows at a phone's width and a desktop's (spec
// 0035 §12, §17), in each project's language, as lean checks of geometry
// and visibility rather than whole journeys: the open, where the tiles fit
// the width, stacked in one column on the phone and side by side on the
// desktop; present mode, entered and left; the parameter bar, which on the
// phone is a Parameters button whose drawer fits the screen; and an edit
// that adds a widget from the gallery, moves it a column with the keyboard
// and saves, on a canvas that keeps its 768 px and scrolls sideways on the
// phone. The full journeys run at the browser's 1,280 px. Each flow saves
// "Sales overview" of its own and deletes it when it ends; the preference
// writes the page sends are held.

/** The widths, a phone's and a desktop's, with a height each. */
const WIDTHS = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

/** The width below which the editor's canvas keeps 768 px and scrolls. */
const CANVAS_MIN = 768;

/** The year the flows open their dashboards on: any year will do, since no flow reads the numbers. */
const YEAR = 2024;

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/**
 * Clicks one of the page's actions: its button on the action bar, or, when
 * the bar has moved it to the More menu for want of room, its item there.
 *
 * @param page - The page, settled.
 * @param id - The action's id, such as `dashboard.present`.
 */
async function invoke(page: Page, id: string): Promise<void> {
  const more = page.locator('main .tm-page-action-bar__more');
  await expect(more).toBeVisible();
  const button = page.locator(`main .tm-page-action-bar [data-tm-action="${id}"]:visible`);
  if ((await button.count()) === 0) {
    await more.click();
  }
  await page.locator(`[data-tm-action="${id}"]:visible`).first().click();
}

/**
 * Asserts that the document does not scroll sideways: whatever is wider
 * than the screen scrolls in a region of its own.
 *
 * @param page - The page.
 * @param where - What the page shows, for the failure message.
 */
async function noSideScroll(page: Page, where: string): Promise<void> {
  const widths = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(widths.content, `${where}: the document's width`).toBeLessThanOrEqual(widths.viewport);
}

/**
 * Asserts that boxes lie within the screen's width.
 *
 * @param boxes - The boxes.
 * @param width - The screen's width.
 * @param what - What the boxes are, for the failure message.
 */
function withinWidth(
  boxes: readonly { readonly x: number; readonly width: number }[],
  width: number,
  what: string,
): void {
  for (const box of boxes) {
    expect(box.x, `${what}: inline start`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${what}: inline end`).toBeLessThanOrEqual(width);
  }
}

/**
 * Asserts the view's tiles: three, within the screen, stacked in one column
 * on the phone, the two report tiles side by side on the desktop.
 *
 * @param tiles - The view's tiles.
 * @param width - The screen's width.
 * @param what - What the page shows, for the failure message.
 */
async function tilesFit(tiles: Locator, width: number, what: string): Promise<void> {
  await expect(tiles).toHaveCount(3);
  const boxes = await boxesOf(tiles);
  withinWidth(boxes, width, `${what}, the tiles`);
  const [pivot, exposure, assignments] = boxes as [
    (typeof boxes)[number],
    (typeof boxes)[number],
    (typeof boxes)[number],
  ];
  if (width < CANVAS_MIN) {
    // One column: each tile the column's width, each below the one before.
    const columns = new Set(boxes.map((box) => `${box.x} ${box.width}`));
    expect(columns.size, `${what}: one column`).toBe(1);
    expect(exposure.y).toBeGreaterThanOrEqual(pivot.y + pivot.height);
    expect(assignments.y).toBeGreaterThanOrEqual(exposure.y + exposure.height);
  } else {
    // The report tiles side by side in the first row, My assignments below them.
    expect(exposure.y, `${what}: the report tiles share a row`).toBe(pivot.y);
    expect(exposure.x, `${what}: the report tiles side by side`).not.toBe(pivot.x);
    expect(assignments.y).toBeGreaterThanOrEqual(pivot.y + pivot.height);
  }
}

test.describe('the dashboard at a phone and a desktop width', () => {
  test.beforeEach(async ({ page, cast }) => {
    client = await openTenant(page, cast.admin);
    await holdUserWrites(page.context());
    saved = await saveSalesOverview(page, client);
  });

  test.afterEach(async ({ page }) => {
    if (saved !== null) {
      await deleteDashboards(page, client, [saved.id]);
      saved = null;
    }
    await releaseUserWrites(page);
  });

  for (const { width, height } of WIDTHS) {
    test(`at ${String(width)} px: the open, present mode and the parameter bar`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      const tiles = page.locator(DASHBOARD.tile);

      // --- The open: the tiles fit the width ---
      await page.goto(`/1/dashboards/${saved!.id}?p.Year=${YEAR}`);
      await tilesSettled(page);
      await tilesFit(tiles, width, 'the open');
      await noSideScroll(page, 'the open');

      // --- The parameter bar: on the phone a button whose drawer fits the screen; else its fields ---
      const bar = page.locator('main tm-report-parameter-bar');
      const compact = bar.locator('.tm-report-parameter-bar__compact');
      if (width < CANVAS_MIN) {
        await expect(compact).toBeVisible();
        await expect(bar.locator('.tm-report-parameter-bar__fields')).toHaveCount(0);
        await compact.getByRole('button').click();
        const drawer = page.locator('tm-report-parameter-drawer');
        await expect(drawer).toBeVisible();
        await expect(drawer.locator('input').first()).toBeVisible();
        withinWidth(await boxesOf(drawer), width, 'the drawer');
        await page.keyboard.press('Escape');
        await expect(drawer).toHaveCount(0);
      } else {
        await expect(bar.locator('.tm-report-parameter-bar__fields')).toBeVisible();
        await expect(compact).toBeHidden();
      }

      // --- Present mode, entered: the tiles still fit; left with Escape ---
      await invoke(page, 'dashboard.present');
      await expect(page).toHaveURL(/[?&]present=/);
      await expect(page.locator('tm-dashboard-page')).toHaveClass(/tm-dashboard-page--presenting/);
      await tilesFit(tiles, width, 'present mode');
      await noSideScroll(page, 'present mode');
      await page.keyboard.press('Escape');
      await expect(page).not.toHaveURL(/[?&]present=/);
      await expect(page.locator('tm-dashboard-page')).not.toHaveClass(
        /tm-dashboard-page--presenting/,
      );
      await tilesFit(tiles, width, 'after present mode');
    });

    test(`at ${String(width)} px: an edit that adds a widget, moves it and saves`, async ({
      page,
      lang,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(`/1/dashboards/${saved!.id}?p.Year=${YEAR}`);
      await tilesSettled(page);

      // --- The editor: its canvas keeps 768 px and scrolls sideways on the phone; else it fits ---
      await openEditor(page, lang as AcmeLanguage, 3);
      const region = page.locator('main .tm-dashboard-editor__region');
      const canvas = page.locator('main .tm-dashboard-editor__canvas');
      const [regionBox] = await boxesOf(region);
      const [canvasBox] = await boxesOf(canvas);
      withinWidth([regionBox!], width, 'the canvas region');
      if (width < CANVAS_MIN) {
        expect(canvasBox!.width, 'the canvas keeps its width').toBeGreaterThanOrEqual(CANVAS_MIN);
        expect(
          await region.evaluate((element) => element.scrollWidth > element.clientWidth),
          'the canvas region scrolls sideways',
        ).toBe(true);
      } else {
        expect(canvasBox!.width, 'the canvas fits its region').toBeLessThanOrEqual(
          regionBox!.width,
        );
      }
      await noSideScroll(page, 'the editor');

      // --- Add: the credit exposure report from the gallery, at the first column below the rest ---
      await invoke(page, 'dashboard.add-widget');
      const gallery = page.locator('tm-dashboard-gallery');
      await expect(gallery).toBeVisible();
      withinWidth(await boxesOf(gallery), width, 'the gallery');
      await gallery
        .locator('[data-group="built-in"] .tm-dashboard-gallery__entry')
        .filter({ hasText: REPORT_TEXT[lang as AcmeLanguage].creditExposure })
        .click();
      await expect(gallery).toHaveCount(0);
      const cells = page.locator(DASHBOARD.cell);
      await expect(cells).toHaveCount(4);
      const added = cells.last();
      await expect(added.locator(DASHBOARD.grip)).toBeFocused();
      expect(await placement(added)).toMatchObject({ col: 1, row: 19 });

      // --- Move: a column toward the inline end, by the grip's arrow ---
      await page.keyboard.press(lang === 'ar' ? 'ArrowLeft' : 'ArrowRight');
      await expect.poll(() => placement(added)).toMatchObject({ col: 2, row: 19 });

      // --- Save: view mode, four tiles, the added one where the move put it ---
      await page.locator('main [data-tm-action="details.save"]').click();
      await expect(page.locator(DASHBOARD.grid)).toBeVisible();
      const tiles = page.locator(DASHBOARD.tile);
      await expect(tiles).toHaveCount(4);
      expect(await placement(tiles.last())).toMatchObject({ col: 2, row: 19 });
      withinWidth(await boxesOf(tiles), width, 'the saved tiles');
      await noSideScroll(page, 'the saved dashboard');
    });
  }
});
