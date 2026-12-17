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
  selectionBarPlace,
  settleRead,
  settled,
  tiles,
  VIEW_TOGGLE_MS,
  viewToggle,
} from '../support/search';

// Stable layout on the search page (spec 0030 §3.1, §3.2, §19): the title,
// the tabs, the search field and the Filters button in row 1, and Refresh,
// the pager and the view toggle in row 2's trailing group, keep their boxes
// while rows are selected (the selection bar swaps the leading group alone,
// its count at the slot's start and its controls one gap apart), while the
// user types and the read runs, and through a result of another
// total, a filter and an empty result, the pager's width and what it
// moves aside (a known gap with a flow of its own, as is Clear below sm);
// with the scrollbars shown, which headless Chromium hides unless told not
// to. And the tabs take the one form each width fixes:
// in the Filters popup below sm, a menu button at sm and md, a segmented
// control from lg; a switch of tab moves nothing. Export's and Import's
// stand-in, which holds their place until their code lands, has their
// exact boxes, and a drill-through list's Open in sits before More, whose
// late arrival below sm moves nothing. The pull-request tier runs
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

/**
 * The boxes of rows 1 and 2 less what the pager's reservation per total
 * moves when a total of another digit count shows: the pager's inline
 * position and width, Refresh's inline position beside it and, below sm,
 * where row 2's group sits at the inline start, the view toggle's. A pin of
 * its own holds those (a known gap).
 *
 * @param boxes - The boxes.
 * @param width - The viewport's width.
 * @returns The boxes that hold still today.
 */
function steady(
  boxes: Awaited<ReturnType<typeof controlBoxes>>,
  width: number,
): Record<string, unknown> {
  const { pager, refresh, view, ...rest } = boxes;
  return {
    ...rest,
    pager: pager === null ? null : { y: pager.y, height: pager.height },
    refresh:
      refresh === null ? null : { y: refresh.y, width: refresh.width, height: refresh.height },
    view:
      view === null || width >= 576 ? view : { y: view.y, width: view.width, height: view.height },
  };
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
      // The bar starts at the slot's start, its controls one gap apart. Below sm More's menu, whose element
      // stays in the slot while the selection empties it, takes no place there.
      const place = await selectionBarPlace(page);
      expect(place.gap, "the slot's gap").toBeGreaterThan(0);
      expect(place, 'the selection bar in its slot').toEqual({
        gap: place.gap,
        start: 0,
        spaces: [place.gap, place.gap],
      });
      // The row's checkbox clears it: below sm the pager lies over the bar's Clear (its own flow, below).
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

    test(`rows 1 and 2 keep their boxes through a result of another total, a filter and an empty result (${width})${tag}`, async ({
      page,
      lang,
      cast,
    }) => {
      const text = SEARCH_TEXT[lang];
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await openAt(page, '/1/customers?view=grid', 'customers', width);
      const base = steady(await controlBoxes(page), width);

      // --- A search's rows, of another total ---
      await settleRead(page, 'customers', () => searchField(page).fill('Trading'));
      expect(steady(await controlBoxes(page), width), 'once the rows land').toEqual(base);

      // --- A filter from the Filters popup: its counter fills the room the button keeps for it ---
      await page.locator('tm-search-host [data-tm-filters]').click();
      await page
        .locator('[data-tm-filters-custom="credit"]')
        .getByRole('radio', { name: text.creditHigh })
        .check();
      await settleRead(page, 'customers', () => page.locator('[data-tm-filters-apply]').click());
      await expect(page.locator('tm-search-host [data-tm-filters] tm-counter')).toHaveText(/1|١/);
      expect(steady(await controlBoxes(page), width), 'with a filter applied').toEqual(base);

      // --- An empty result: the state shows inside the region ---
      await settleRead(page, 'customers', () => searchField(page).fill('zzzz'));
      await expect(page.locator('tm-search-host tm-search-state')).toContainText(text.noMatches);
      expect(steady(await controlBoxes(page), width), 'with no rows').toEqual(base);
    });

    // A known gap, pinned as it stands so that its fix shows: the pager
    // reserves its status's width for the digits of the total it shows (spec
    // 0023 §8.1), so a total of another digit count (one row against the
    // page's tens) narrows it, where spec 0030 §19 keeps the pager's reserved
    // width. The two specs disagree; once they are aligned the pin fails and
    // turns into the equality it stands for.
    test(`known gap: the pager narrows for a total of fewer digits (${width})${tag}`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await openAt(page, '/1/customers?view=grid', 'customers', width);
      const { pager } = await controlBoxes(page);
      expect(pager, 'the pager shows').not.toBeNull();

      // One customer's code: a total of one.
      await settleRead(page, 'customers', () => searchField(page).fill('C-001'));
      await expect(gridRows(page)).toHaveCount(1);
      const after = await controlBoxes(page);
      expect(after.pager!.width, 'known gap: the pager keeps no reserved width').toBeLessThan(
        pager!.width,
      );
    });
  }

  // The selection bar swaps the leading group alone (spec 0030 §3.2), so its
  // Clear takes a tap and the page stays. Below sm it is a known gap, pinned
  // as it stands so that its fix shows: the pager lies over the bar's Clear,
  // so what is drawn at Clear's centre is the pager: its Next, or the space
  // between its buttons, as the fonts' widths place the bar. From sm the flow
  // taps there, as a user would, and the selection clears.
  for (const width of [1440, 390] as const) {
    test(`the selection bar's Clear takes a tap, and the page stays (${width})`, async ({
      page,
      cast,
    }) => {
      await signInAs(page, cast.user);
      // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
      await warmUp(page, '/1');
      await openAt(page, '/1/customers?view=grid', 'customers', width);
      const address = page.url();

      await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
      const clear = page.locator('tm-search-host [data-tm-selection-clear]');
      await expect(clear).toBeVisible();
      const box = (await clear.boundingBox())!;
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

      // --- What is drawn at Clear's centre: the pager below sm (the known gap), Clear from sm ---
      const drawn = await page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return {
          pager: Boolean(element?.closest('tm-pager')),
          clear: Boolean(element?.closest('[data-tm-selection-clear]')),
        };
      }, centre);
      if (width < 576) {
        expect(drawn, 'known gap: the pager lies over Clear').toEqual({
          pager: true,
          clear: false,
        });
        return;
      }
      expect(drawn, 'Clear is drawn at its centre').toEqual({ pager: false, clear: true });

      // --- The tap clears the selection, and the page stays ---
      await page.mouse.click(centre.x, centre.y);
      await expect(page.locator('tm-search-host [data-tm-selection-count]')).toHaveCount(0);
      expect(page.url(), 'the page stays').toBe(address);
    });
  }

  // The Columns button heads a sticky row-end column (spec 0030 §3.2, §18):
  // while the grid scrolls sideways, at either end and between, it stays at
  // the grid's inline end, the right in English and the left in Arabic,
  // drawn over the cells that pass under it.
  test('the Columns button keeps the inline end while the grid scrolls sideways (390)', async ({
    page,
    lang,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await openAt(page, '/1/customers?view=grid', 'customers', 390);
    const scroller = page.locator('tm-search-host .tm-grid__scroller');
    const columns = page.locator('tm-search-host [data-tm-columns]');
    await expect(columns).toBeVisible();

    // The grid is wider than the narrow viewport, so it scrolls sideways.
    const overflow = await scroller.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    );
    expect(overflow, 'the room the grid scrolls through').toBeGreaterThan(0);

    for (const share of [0, 0.5, 1]) {
      // --- Scrolled a share of the way to the inline end ---
      await scroller.evaluate(
        (element, { share, rtl }) => {
          const reach = (element.scrollWidth - element.clientWidth) * share;
          // An RTL scroller counts its scroll position down from zero toward its inline end.
          element.scrollLeft = rtl ? -reach : reach;
        },
        { share, rtl: lang === 'ar' },
      );
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

      const at = await columns.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const grid = button.closest('.tm-grid__scroller')!.getBoundingClientRect();
        // What is drawn at the button's centre: the button, not a cell passing under it.
        const drawn = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return {
          left: box.left - grid.left,
          right: grid.right - box.right,
          width: box.width,
          drawn: drawn !== null && button.contains(drawn),
        };
      });
      const end = lang === 'ar' ? at.left : at.right;
      const start = lang === 'ar' ? at.right : at.left;
      expect(at.drawn, `drawn on top (${share})`).toBe(true);
      // Within a scrollbar's width and a cell's padding of the inline end, never past it.
      expect(end, `at the inline end (${share})`).toBeGreaterThanOrEqual(0);
      expect(end, `at the inline end (${share})`).toBeLessThan(at.width);
      expect(start, `on the inline end's side (${share})`).toBeGreaterThan(end);
    }
  });

  test("Export and Import's stand-in holds their exact place, so their code's arrival moves nothing (1440)", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await openAt(page, '/1/customers?view=grid', 'customers', 1440);
    await expect(page.locator('tm-search-host tm-search-transfer [data-tm-import]')).toBeVisible();
    // Once the controls render, the stand-in gives way.
    await expect(
      page.locator('tm-search-host .tm-search-transfer-standin button').first(),
    ).toBeHidden();

    // --- The controls' boxes, then the stand-in's in their place, as the first frame showed it ---
    const boxes = await page.evaluate(() => {
      const rects = (selector: string) =>
        [...document.querySelectorAll(selector)].map((element) => {
          const { x, y, width, height } = element.getBoundingClientRect();
          return {
            x: Math.round(x),
            y: Math.round(y),
            width: Math.round(width),
            height: Math.round(height),
          };
        });
      const controls = document.querySelector<HTMLElement>('tm-search-host tm-search-transfer')!;
      const standin = document.querySelector<HTMLElement>(
        'tm-search-host .tm-search-transfer-standin',
      )!;
      const shown = rects('tm-search-host tm-search-transfer button');
      controls.style.display = 'none';
      standin.style.display = 'contents';
      const held = rects('tm-search-host .tm-search-transfer-standin button');
      controls.style.display = '';
      standin.style.display = '';
      return { shown, held };
    });
    // Export as a menu, and Import.
    expect(boxes.shown).toHaveLength(2);
    expect(boxes.held).toEqual(boxes.shown);
  });

  test("a drill-through list's Open in comes before More, so More's late arrival moves nothing (390)", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    // A drill's list of every customer but one code no customer has, its filter riding the payload.
    const payload = Buffer.from(JSON.stringify({ filter: "Code != 'none'" })).toString('base64url');
    await openAt(page, `/1/list/customers#d=${payload}`, 'customers', 390);
    // Below sm, Export's item reaches More only once the controls' code lands, so More arrives late.
    await expect(page.locator('tm-search-host [data-tm-more]')).toBeVisible();
    await expect(page.locator('tm-search-host [data-tm-open-in]')).toBeVisible();

    // --- Open in's box with More, then as the first frame showed it, before More arrived ---
    const boxes = await page.evaluate(() => {
      const box = () => {
        const { x, y, width, height } = document
          .querySelector('tm-search-host [data-tm-open-in]')!
          .getBoundingClientRect();
        return {
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        };
      };
      const more = document.querySelector<HTMLElement>('tm-search-host .tm-search-host__more')!;
      const shown = box();
      more.style.display = 'none';
      const held = box();
      more.style.display = '';
      return { shown, held };
    });
    expect(boxes.held).toEqual(boxes.shown);
  });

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
      // Below sm the tab is one of the popup's choices, so the Filters button counts it, in the room it keeps.
      expect(await controlBoxes(page), 'on the Open tab').toEqual(base);
    });
  }
});
