// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { type Locator, type Page } from '@playwright/test';

import { expect, test } from '../support/acme';
import { openTenant } from '../support/details';
import { deleteIds } from '../support/entity';
import { pressUntilFocused } from '../support/search';

// The dashboard editor from the keyboard alone (spec 0035 §13): a new
// dashboard's empty canvas offers Add widget; the gallery's switch moves to
// its Other list, whose Recently visited entry adds a tile at the first
// column and hands focus to the tile's grip; the grip's arrows move the tile
// a column toward the inline end and back, Shift with the arrows widens and
// narrows it, each change announced; Up at the first row says it can go no
// further; a second tile, added below it, is removed with Delete, focus
// back on the first tile's grip; Mod+S saves the layout, which the saved
// dashboard shows; and the
// dashboard is deleted through the API at the end. Each project's
// administrator saves a dashboard of its own, so the projects run in
// parallel.

/** The editor's parts. */
const EDITOR = {
  /** The empty canvas's Add widget. */
  first: '.tm-dashboard-editor__first',
  /** A tile's cell on the canvas, which carries its placement. */
  cell: '.tm-dashboard-editor__cell',
  /** A tile's grip, which moves and resizes it. */
  grip: '.tm-dashboard-editor__grip',
  /** The gallery's switch between its Reports and Other lists. */
  kinds: 'tm-dashboard-gallery .tm-dashboard-gallery__kinds',
  /** An entry of the gallery's list. */
  entry: 'tm-dashboard-gallery .tm-dashboard-gallery__entry',
} as const;

/** The texts the flow matches, by language. */
const TEXT = {
  en: { cantMove: "Can't move further." },
  ar: { cantMove: 'لا يمكن النقل أكثر.' },
} as const;

/**
 * A cell's placement, as its custom properties carry it.
 *
 * @param cell - The cell.
 * @returns Its first column, its columns, its first row and its rows.
 */
async function placement(
  cell: Locator,
): Promise<{ col: number; span: number; row: number; rows: number }> {
  return cell.evaluate((element) => {
    const style = getComputedStyle(element);
    const read = (name: string): number => Number(style.getPropertyValue(name).trim());
    return {
      col: read('--tm-col'),
      span: read('--tm-span'),
      row: read('--tm-row'),
      rows: read('--tm-rows'),
    };
  });
}

/**
 * Presses Tab until a gallery entry whose text starts with a title holds focus.
 *
 * @param page - The page, the gallery open.
 * @param title - The entry's title.
 */
async function focusEntry(page: Page, title: string | RegExp): Promise<void> {
  const reached = (): Promise<string> =>
    page.evaluate(
      (selector) => document.activeElement?.closest(selector)?.textContent?.trim() ?? '',
      EDITOR.entry,
    );
  for (let press = 0; press < 20; press++) {
    const text = await reached();
    if (typeof title === 'string' ? text.startsWith(title) : title.test(text)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  expect(await reached(), 'Tab reaches the entry').toMatch(title);
}

/**
 * The words the live announcer last read out.
 *
 * @param page - The page.
 * @returns Its text.
 */
function announcement(page: Page): Locator {
  return page.locator('.cdk-live-announcer-element');
}

test.describe('dashboard keyboard', () => {
  test('Add widget, the gallery, a grip that moves and resizes its tile, and Mod+S', async ({
    page,
    cast,
    lang,
    text,
  }) => {
    const rtl = lang === 'ar';
    const end = rtl ? 'ArrowLeft' : 'ArrowRight';
    const start = rtl ? 'ArrowRight' : 'ArrowLeft';
    const client = await openTenant(page, cast.admin);
    let id: number | null = null;
    try {
      // --- A new dashboard: its empty canvas offers Add widget ---
      await page.goto('/1/dashboards/new');
      await expect(page.locator(EDITOR.first)).toBeVisible();
      await pressUntilFocused(page, 'Tab', EDITOR.first);
      await page.keyboard.press('Enter');

      // --- The gallery: its switch to Other, then Recently visited ---
      await expect(page.locator(EDITOR.kinds)).toBeVisible();
      await pressUntilFocused(page, 'Tab', EDITOR.kinds);
      await page.keyboard.press(end);
      await expect(page.locator('tm-dashboard-gallery [data-group="other"]')).toBeVisible();
      // Titled, even on a new dashboard, where no grid has rendered before the editor.
      await expect(page.locator(EDITOR.entry).filter({ hasText: text.recents })).toBeVisible();
      await focusEntry(page, text.recents);
      await page.keyboard.press('Enter');
      await expect(page.locator('tm-dashboard-gallery')).toHaveCount(0);

      // --- The added tile: at the first column, its grip focused ---
      const cell = page.locator(EDITOR.cell);
      await expect(cell).toHaveCount(1);
      await expect(cell.locator(EDITOR.grip)).toBeFocused();
      const added = await placement(cell);
      expect(added).toMatchObject({ col: 1, row: 1 });

      // --- The grip's arrows: a column toward the inline end, announced ---
      await page.keyboard.press(end);
      await expect.poll(() => placement(cell)).toMatchObject({ col: 2, span: added.span });
      await expect(announcement(page)).not.toBeEmpty();
      await expect(cell.locator(EDITOR.grip)).toBeFocused();

      // --- Shift and the arrows: narrower, then wider again ---
      await page.keyboard.press(`Shift+${start}`);
      await expect.poll(() => placement(cell)).toMatchObject({ col: 2, span: added.span - 1 });
      await page.keyboard.press(`Shift+${end}`);
      await expect.poll(() => placement(cell)).toMatchObject({ col: 2, span: added.span });

      // --- Up at the first row: no further ---
      await page.keyboard.press('ArrowUp');
      await expect(announcement(page)).toHaveText(TEXT[lang].cantMove);
      expect(await placement(cell)).toMatchObject({ col: 2, row: 1 });

      // --- A second tile, below the first, removed with Delete: focus back on the first's grip ---
      // The page actions sit above the canvas: Shift+Tab reaches Add widget from the tile's grip.
      await pressUntilFocused(page, 'Shift+Tab', '[data-tm-action="dashboard.add-widget"]');
      await page.keyboard.press('Enter');
      await expect(page.locator(EDITOR.kinds)).toBeVisible();
      await pressUntilFocused(page, 'Tab', EDITOR.kinds);
      await page.keyboard.press(end);
      await expect(page.locator('tm-dashboard-gallery [data-group="other"]')).toBeVisible();
      await focusEntry(page, text.toMe);
      await page.keyboard.press('Enter');
      await expect(cell).toHaveCount(2);
      const second = cell.nth(1);
      await expect(second.locator(EDITOR.grip)).toBeFocused();
      expect(await placement(second)).toMatchObject({ col: 1, row: added.row + added.rows });
      await page.keyboard.press('Delete');
      await expect(cell).toHaveCount(1);
      await expect(cell.locator(EDITOR.grip)).toBeFocused();

      // --- Mod+S: saved, the dashboard shows the tile where the keys put it ---
      const saved = page.waitForResponse((response) =>
        new URL(response.url()).pathname.endsWith('/dashboards/save'),
      );
      await page.keyboard.press('ControlOrMeta+s');
      expect((await saved).status()).toBe(200);
      await expect(page).toHaveURL(/\/1\/dashboards\/\d+$/);
      id = Number(/\/dashboards\/(\d+)$/.exec(new URL(page.url()).pathname)![1]);
      const tile = page.locator('tm-dashboard-grid [data-tile]');
      await expect(tile).toHaveCount(1);
      await expect.poll(() => placement(tile)).toMatchObject({ col: 2, span: added.span, row: 1 });
    } finally {
      if (id !== null) {
        expect(await deleteIds(page, client, 'dashboards', [id])).toBe(200);
      }
    }
  });
});
