// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  SEARCH_TEXT,
  type SearchWidth,
  controlBoxes,
  gridRows,
  isRead,
  progressBar,
  searchField,
  settleRead,
  settled,
  tiles,
  VIEW_TOGGLE_MS,
  viewToggle,
} from '../support/search';

// Stable layout on the search page (spec 0030 §3.1, §3.2, §19): the title,
// the tabs, the search field and the Filters button in row 1, and Refresh,
// the pager and the view toggle in row 2's trailing group, keep their boxes
// while rows are selected (the selection bar swaps the leading group alone)
// and while the user types and the read runs, and, once known gaps close,
// through a result of another total, a filter and an empty result;
// with the scrollbars shown, which headless Chromium hides unless told not
// to. And the tabs take the one form each width fixes:
// in the Filters popup below sm, a menu button at sm and md, a segmented
// control from lg; a switch of tab moves nothing. The pull-request tier runs
// the widest and the narrowest widths; the nightly tier the two between.

test.use({
  launchOptions: {
    args: ['--ignore-certificate-errors'],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
});

/** Each width, and whether the nightly tier alone runs it. */
const WIDTHS: readonly { readonly width: SearchWidth; readonly tag: string }[] = [
  { width: 1440, tag: '' },
  { width: 390, tag: '' },
  { width: 768, tag: ' @nightly' },
  { width: 992, tag: ' @nightly' },
];

/** A hold on the page's reads of an entity: each read waits until the flow lets it go. */
interface ReadHold {
  /** Lets every held read continue, and every later one pass. */
  release(): Promise<void>;
}

/**
 * Holds every read of the customers the context's pages send, from now on.
 *
 * @param page - The page.
 * @returns The hold.
 */
async function holdReads(page: Page): Promise<ReadHold> {
  const held: Route[] = [];
  let holding = true;
  await page.context().route(
    (url) => isRead(url, 'customers'),
    (route) => (holding ? void held.push(route) : route.fallback()),
  );
  return {
    release: async () => {
      holding = false;
      // A read the page aborted has no request left to continue; that is not the flow's failure.
      await Promise.all(held.splice(0).map((route) => route.fallback().catch(() => undefined)));
    },
  };
}

/**
 * Opens a page at a width and waits until its controls rest: the rows or
 * the tiles, the pager's status, the view toggle's own code and the fonts.
 *
 * @param page - The signed-in page.
 * @param url - The page's address.
 * @param segment - The entity's segment.
 * @param width - The viewport's width.
 */
async function openAt(page: Page, url: string, segment: string, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await settleRead(page, segment, () => page.goto(url));
  await expect(gridRows(page).or(tiles(page)).first()).toBeVisible();
  await expect(page.locator('tm-pager .tm-pager__fraction')).toBeVisible();
  await expect(viewToggle(page)).toBeVisible({ timeout: VIEW_TOGGLE_MS });
  await page.evaluate(() => document.fonts.ready);
}

test.describe('search geometry', () => {
  for (const { width, tag } of WIDTHS) {
    test(`rows 1 and 2 keep their boxes through a selection, typing and the read it sets off (${width})${tag}`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      // The grid at every width, so a row's checkbox selects it.
      await openAt(page, '/1/customers?view=grid', 'customers', width);
      const base = await controlBoxes(page);
      expect(base.title, 'the title shows').not.toBeNull();
      expect(base.refresh, 'Refresh shows').not.toBeNull();

      // --- A selection: the bar takes the leading group's place alone ---
      await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
      await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
      expect(await controlBoxes(page), 'while a row is selected').toEqual(base);
      // The row's checkbox clears it: below sm the pager's Next lies over the bar's Clear (a known gap, below).
      await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
      await expect(page.locator('tm-search-host [data-tm-selection-count]')).toHaveCount(0);

      // --- Typing, with the read held: the progress bar overlays the region ---
      const hold = await holdReads(page);
      await searchField(page).click();
      await page.keyboard.type('Al');
      await expect(progressBar(page)).toBeVisible();
      expect(await controlBoxes(page), 'while the read runs').toEqual(base);
      await hold.release();
      await settled(page);
    });

    // Known gaps, so the flow is expected to fail until they close: the
    // pager reserves its status's width for the total it shows, so
    // a result of another total moves Refresh and narrows the pager; and the
    // Filters button's count slot is narrower than a count, so the count's
    // arrival widens the button and moves the field. Spec 0030 §3.2 and §19
    // fix both boxes; the pager's reservation is spec 0023 §8.1's. Below sm,
    // too, the selection bar's Clear lies under the pager's Next, which takes
    // its clicks, though §3.2 has the bar swap the leading group alone.
    test(`rows 1 and 2 keep their boxes through a result of another total, a filter and an empty result (${width})${tag}`, async ({
      page,
      lang,
      cast,
    }) => {
      test.fail();
      const text = SEARCH_TEXT[lang];
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await openAt(page, '/1/customers?view=grid', 'customers', width);
      const base = await controlBoxes(page);

      // --- A search's rows, of another total ---
      await settleRead(page, 'customers', () => searchField(page).fill('Trading'));
      expect(await controlBoxes(page), 'once the rows land').toEqual(base);

      // --- A filter from the Filters popup: its counter fills the room the button keeps for it ---
      await page.locator('tm-search-host [data-tm-filters]').click();
      await page
        .locator('[data-tm-filters-custom="credit"]')
        .getByRole('radio', { name: text.creditHigh })
        .check();
      await settleRead(page, 'customers', () => page.locator('[data-tm-filters-apply]').click());
      await expect(page.locator('tm-search-host [data-tm-filters] tm-counter')).toHaveText(/1|١/);
      expect(await controlBoxes(page), 'with a filter applied').toEqual(base);

      // --- An empty result: the state shows inside the region ---
      await settleRead(page, 'customers', () => searchField(page).fill('zzzz'));
      await expect(page.locator('tm-search-host tm-search-state')).toContainText(text.noMatches);
      expect(await controlBoxes(page), 'with no rows').toEqual(base);
    });
  }

  for (const { width, tag } of WIDTHS) {
    test(`the tabs take the form the width fixes, and a switch of tab moves nothing (${width})${tag}`, async ({
      page,
      lang,
      cast,
    }) => {
      const text = SEARCH_TEXT[lang];
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await openAt(page, '/1/sales-invoices', 'sales-invoices', width);
      const base = await controlBoxes(page);

      if (width < 576) {
        // --- Below sm: no tabs in row 1, a radio group in the Filters popup ---
        expect(base.tabs).toBeNull();
        await page.locator('tm-search-host [data-tm-filters]').click();
        const choices = page.locator('[data-tm-filters-tabs]');
        await expect(choices.getByRole('radio', { name: text.tabAll })).toBeChecked();
        await choices.getByRole('radio', { name: text.tabOpen }).check();
        await settleRead(page, 'sales-invoices', () =>
          page.locator('[data-tm-filters-apply]').click(),
        );
      } else if (width < 992) {
        // --- At sm and md: a menu button as wide as the widest label, the current one shown ---
        const button = page.locator('tm-search-host tm-search-tabs-menu [data-tm-tabs]');
        const current = button.locator('.tm-search-tabs-menu__label--current');
        await expect(current).toHaveText(text.tabAll);
        await button.click();
        await settleRead(page, 'sales-invoices', () =>
          page.getByRole('menuitemradio', { name: text.tabOpen }).click(),
        );
        await expect(current).toHaveText(text.tabOpen);
      } else {
        // --- From lg: a segmented control ---
        const tabs = page.locator('tm-search-host tm-segmented[data-tm-tabs]');
        await expect(tabs.getByRole('radio', { name: text.tabAll })).toBeChecked();
        await settleRead(page, 'sales-invoices', () =>
          tabs.getByRole('radio', { name: text.tabOpen }).click(),
        );
        await expect(tabs.getByRole('radio', { name: text.tabOpen })).toBeChecked();
      }

      await expect(page).toHaveURL('/1/sales-invoices?tab=open');
      // Below sm the tab is one of the popup's choices, so the Filters button counts it, and
      // its count slot's known gap (the flow above) widens it and moves row 1's field and title:
      // there, row 2 holds still. From sm every control does.
      const shown = await controlBoxes(page);
      if (width < 576) {
        const row2 = ({ refresh, pager, view }: typeof base): unknown => ({ refresh, pager, view });
        expect(row2(shown), 'row 2 on the Open tab').toEqual(row2(base));
      } else {
        expect(shown, 'on the Open tab').toEqual(base);
      }
    });
  }
});
