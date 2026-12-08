// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Locator, Page } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  SHELL_TEXT,
  type StoredPin,
  closeHeld,
  launcherField,
  openSessionMenu,
  pinChips,
  pinnedBar,
  servePins,
  sessionButton,
} from '../support/shell';

// The shell at every breakpoint (spec 0027 §7.1, §13): on the sandbox, so
// its marker shows, the app bar's items are checked cell by cell at 390,
// 576, 768, 992, 1200 and 1440 px: the mark or the wordmark, Menu alone or
// grouped with its word, search as an icon after the spacer, in the group,
// or as a field of at most 280, 440 or 560 px with its keycap from xl, the
// 30 px bell and tray, the marker as a circle or a chip, and the session
// button's avatar, tenant name and user name, with 30 px icon buttons and
// gaps of 6 px below md and 8 px from md. The pinned bar shows at every
// width, as pills with the current one first below md; the launcher opens as
// the sheet, full screen below sm and with the pinned band, below md, and as
// the panel from md; the session menu opens inside the viewport, and the
// page never scrolls sideways. The sandbox serves three pins, the routed
// page's last. A phone width and a desktop width run on each pull request;
// the rest run nightly.

/** The sandbox's pins: the routed page, Customers, is the last. */
const PINS: readonly StoredPin[] = [
  { id: 'centersx', url: 'centers', title: 'Centers' },
  { id: 'invoices', url: 'sales-invoices', title: 'Sales invoices' },
  { id: 'customer', url: 'customers', title: 'Customers' },
];

/** The widths, each with whether it runs on pull requests. */
const WIDTHS = [
  { width: 390, pr: true },
  { width: 576, pr: false },
  { width: 768, pr: false },
  { width: 992, pr: false },
  { width: 1200, pr: true },
  { width: 1440, pr: false },
] as const;

/** The height every width runs at. */
const HEIGHT = 800;

/**
 * Whether an element is drawn: in the layout, with a size.
 *
 * @param locator - The element.
 * @returns Whether it is visible.
 */
function drawn(locator: Locator): Promise<boolean> {
  return locator.isVisible();
}

/**
 * A box's width and height, rounded to the pixel; an element that is not
 * rendered takes none.
 *
 * @param locator - The element.
 * @returns Its size.
 */
async function size(locator: Locator): Promise<{ width: number; height: number }> {
  const box = await locator.boundingBox();
  return box === null
    ? { width: 0, height: 0 }
    : { width: Math.round(box.width), height: Math.round(box.height) };
}

/**
 * Checks that an open overlay lies inside the viewport.
 *
 * @param overlay - The overlay.
 * @param width - The viewport's width.
 */
async function insideViewport(overlay: Locator, width: number): Promise<void> {
  const box = (await overlay.boundingBox())!;
  expect(box.x, 'the overlay starts inside the viewport').toBeGreaterThanOrEqual(0);
  expect(Math.round(box.x + box.width), 'the overlay ends inside the viewport').toBeLessThanOrEqual(
    width,
  );
}

/**
 * Checks the app bar's items at a width against the app bar's composition at
 * that width.
 *
 * @param page - The page, on the sandbox.
 * @param lang - The project's language.
 * @param width - The viewport's width.
 */
async function checkAppBar(page: Page, lang: AcmeLanguage, width: number): Promise<void> {
  const bar = page.locator('tm-app-bar');
  const sm = width >= 576;
  const md = width >= 768;
  const lg = width >= 992;

  // --- The wordmark: the 18 px mark below sm, the 14 px wordmark from sm ---
  expect((await size(bar.locator('.tm-app-bar__wordmark img'))).height).toBe(sm ? 14 : 18);

  // --- The gaps: 6 px below sm, 8 px from sm ---
  expect(await bar.evaluate((element) => getComputedStyle(element).columnGap)).toBe(
    sm ? '8px' : '6px',
  );

  // --- Menu: a 30 px icon button below sm, grouped with its word from sm ---
  await expect(bar.locator('.tm-app-bar__menu')).toBeVisible();
  expect(await drawn(bar.locator('.tm-app-bar__menu .tm-app-bar__wide'))).toBe(sm);
  if (!sm) {
    for (const button of ['.tm-app-bar__menu', '.tm-app-bar__narrow-search']) {
      expect(await size(bar.locator(button)), button).toEqual({
        width: 30,
        height: 30,
      });
    }
  }

  // --- Search: after the spacer below sm, the group's icon at sm, the field from md ---
  expect(await drawn(bar.locator('.tm-app-bar__narrow-search'))).toBe(!sm);
  expect(await drawn(bar.locator('.tm-app-bar__group-search'))).toBe(sm && !md);
  expect(await drawn(bar.locator('.tm-app-bar__field'))).toBe(md);
  expect(await drawn(bar.locator('.tm-app-bar__keycap'))).toBe(lg);
  if (sm && !md) {
    expect((await size(bar.locator('.tm-app-bar__group'))).height).toBe(30);
  }
  if (md) {
    const most = width >= 1440 ? 560 : lg ? 440 : 280;
    expect((await size(bar.locator('.tm-app-bar__field'))).width).toBeLessThanOrEqual(most);
  }

  // --- Back and forward show in installed mode alone ---
  await expect(bar.locator('.tm-app-bar__history')).toHaveCount(0);

  // --- The bell and the tray: 30 px icon buttons at every width ---
  for (const slot of ['bell', 'tray']) {
    expect(await size(bar.locator(`[data-tm-slot="${slot}"] > button`))).toEqual({
      width: 30,
      height: 30,
    });
  }
  // The reserved slots take no width.
  for (const slot of await bar.locator('[data-tm-slot="help"], [data-tm-slot="assistant"]').all()) {
    expect((await size(slot)).width).toBe(0);
  }

  // --- The sandbox marker: a 24 px circle below sm, a chip with its word from sm ---
  const marker = bar.locator('.tm-app-bar__marker[data-tm-marker="sandbox"]');
  await expect(marker).toBeVisible();
  await expect(marker).toHaveAccessibleName(new RegExp(SHELL_TEXT[lang].sandbox));
  if (sm) {
    expect((await size(marker.locator('.tm-app-bar__marker-label'))).width).toBeGreaterThan(1);
  } else {
    expect(await size(marker)).toEqual({ width: 24, height: 24 });
  }

  // --- The session button: the avatar, then the tenant's name from sm and the user's from lg ---
  await expect(sessionButton(page, lang)).toBeVisible();
  expect(await drawn(bar.locator('.tm-app-bar__session .tm-app-bar__tenant'))).toBe(sm);
  expect(await drawn(bar.locator('.tm-app-bar__session .tm-app-bar__user'))).toBe(lg);
  if (sm) {
    expect((await size(bar.locator('.tm-app-bar__session'))).width).toBeLessThanOrEqual(260);
  }
}

test.describe('the shell at every width', () => {
  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.user);
    await servePins(page, PINS, 2);
    await warmUp(page, '/2');
  });

  // The pins were served, and nothing the flow sends reaches the user's stored ones.
  test.afterEach(async ({ page }) => {
    await closeHeld(page, 2);
  });

  for (const { width, pr } of WIDTHS) {
    test(`the app bar, the pinned bar, the launcher and the session menu at ${width} px${pr ? '' : ' @nightly'}`, async ({
      page,
      lang,
    }) => {
      const text = SHELL_TEXT[lang];
      const md = width >= 768;
      await page.setViewportSize({ width, height: HEIGHT });
      await page.goto('/2/customers');
      await expect(sessionButton(page, lang)).toBeVisible();

      await checkAppBar(page, lang, width);

      // --- The pinned bar: in the stored order from md; 24 px pills, the current one first, below md ---
      await expect(pinnedBar(page)).toBeVisible();
      const chips = pinChips(page);
      await expect(chips).toHaveCount(PINS.length);
      const current = md ? chips.last() : chips.first();
      await expect(current).toHaveClass(/tm-pinned-bar__chip--current/);
      if (!md) {
        expect((await size(current)).height).toBe(24);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        'the page never scrolls sideways',
      ).toBeLessThanOrEqual(width);

      // --- The launcher: the sheet below sm, the panel from sm ---
      if (width < 576) {
        await page.locator('tm-app-bar .tm-app-bar__narrow-search').click();
        const sheet = page.locator('.tm-launcher__sheet');
        await expect(sheet).toBeVisible();
        // Full screen below sm, by its layout box, which the modal's entrance motion leaves alone.
        if (width < 576) {
          expect(
            await sheet.evaluate((element: HTMLElement) => [
              element.offsetWidth,
              element.offsetHeight,
            ]),
          ).toEqual([width, HEIGHT]);
        }
      } else if (width < 768) {
        await page.locator('tm-app-bar .tm-app-bar__group-search').click();
      } else {
        await page.keyboard.press('ControlOrMeta+K');
        await expect(launcherField(page)).toBeFocused();
      }
      const listbox = page.getByRole('listbox');
      await expect(listbox).toBeVisible();
      await insideViewport(listbox, width);
      // The pinned band shows below md alone, where the bar is pills.
      await expect(
        listbox.getByRole('group', { name: text.launcherPinned, exact: true }),
      ).toHaveCount(md ? 0 : 1);
      await page.keyboard.press('Escape');
      await expect(listbox).toHaveCount(0);

      // --- The session menu, inside the viewport ---
      const menu = await openSessionMenu(page, lang);
      await insideViewport(menu, width);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    });
  }
});
