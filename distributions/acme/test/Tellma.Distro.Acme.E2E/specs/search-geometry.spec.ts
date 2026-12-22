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
// moves aside (a known gap with a flow of its own); with the scrollbars
// shown, which headless Chromium hides unless told not to. Below sm,
// Refresh, the view toggle and a tree's Tree/List toggle fold into the
// leading group's More, so the trailing group is the pager alone, and a
// selection takes the whole row: the pager leaves while rows are selected
// and comes back on Clear, which takes a tap. And the tabs take the one
// form each width fixes:
// in the Filters popup below sm, a menu button at sm and md, a segmented
// control from lg; a switch of tab moves nothing. Export's and Import's
// stand-in, which holds their place until their code lands, has their
// exact boxes, and a drill-through list's Open in sits before More, whose
// late arrival below sm moves nothing. A tree's grid and tiles lie on the
// page's grey as a list's do, its tiles to the page's very edge. The pull-request tier runs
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
  // Below sm the toggle is folded into More, whose code loads with the first rows.
  await expect(
    width < 576 ? page.locator('tm-search-host [data-tm-more]') : viewToggle(page),
  ).toBeVisible({ timeout: VIEW_TOGGLE_MS });
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The boxes of rows 1 and 2 less what the pager's reservation per total
 * moves when a total of another digit count shows: the pager's inline
 * position and width and Refresh's inline position beside it. A pin of
 * its own holds those (a known gap). Below sm Refresh and the view toggle
 * are folded into More, so they have no box.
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
    view,
  };
}

/** Row 2's layout below sm: what its trailing group holds, what it clips, and how far its two groups overlap. */
interface RowTwo {
  /** The trailing group's drawn items, by element name. */
  readonly end: readonly string[];
  /** The drawn items of either group that pass the row's box, by element name. */
  readonly clipped: readonly string[];
  /** How far, in pixels, the leading group's drawn items overlap the trailing group's along the row. */
  readonly overlap: number;
}

/**
 * Row 2's layout: its trailing group's drawn items, the drawn items of
 * either group the row clips, and how far the groups overlap along it.
 *
 * @param page - The page.
 * @returns The layout.
 */
function rowTwo(page: Page): Promise<RowTwo> {
  return page.evaluate(() => {
    const row = document
      .querySelector('tm-search-host .tm-page-header__toolbar')!
      .getBoundingClientRect();
    /** A group's drawn items. */
    const drawn = (group: string): Element[] =>
      [
        ...(document
          .querySelector(`tm-search-host .tm-page-header__toolbar > ${group}`)
          ?.querySelectorAll(':scope > *') ?? []),
      ].filter((item) => item.getBoundingClientRect().width > 0);
    const start = drawn('.tm-page-header__toolbar-start');
    const end = drawn('.tm-page-header__end');
    /** The span along the row a set of items covers. */
    const span = (items: Element[]): [number, number] =>
      items.length === 0
        ? [0, 0]
        : [
            Math.min(...items.map((item) => item.getBoundingClientRect().left)),
            Math.max(...items.map((item) => item.getBoundingClientRect().right)),
          ];
    const [a, b] = [span(start), span(end)];
    return {
      end: end.map((item) => item.localName),
      clipped: [...start, ...end]
        .filter((item) => {
          const box = item.getBoundingClientRect();
          return box.left < row.left - 0.5 || box.right > row.right + 0.5;
        })
        .map((item) => item.localName),
      overlap: Math.max(0, Math.round(Math.min(a[1], b[1]) - Math.max(a[0], b[0]))),
    };
  });
}

/**
 * Selects the first row if none is, then taps the selection bar's Clear at
 * its centre, as a user would: Clear is what is drawn there, the tap clears
 * the selection, and the page stays.
 *
 * @param page - The page, its grid's rows shown.
 */
async function tapClear(page: Page): Promise<void> {
  const count = page.locator('tm-search-host [data-tm-selection-count]');
  if ((await count.count()) === 0) {
    await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
  }
  const address = page.url();
  const clear = page.locator('tm-search-host [data-tm-selection-clear]');
  await expect(clear).toBeVisible();
  const box = (await clear.boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const drawn = await page.evaluate(
    ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('[data-tm-selection-clear]')),
    centre,
  );
  expect(drawn, 'Clear is drawn at its centre').toBe(true);
  await page.mouse.click(centre.x, centre.y);
  await expect(count).toHaveCount(0);
  expect(page.url(), 'the page stays').toBe(address);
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
      // Below sm Refresh is folded into More.
      expect(base.refresh === null, 'Refresh folds below sm').toBe(width < 576);

      // --- A selection: the bar takes the leading group's place alone, and below sm the pager's too ---
      await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
      await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
      expect(await controlBoxes(page), 'while a row is selected').toEqual(
        width < 576 ? { ...base, pager: null } : base,
      );
      // The bar starts at the slot's start, its controls one gap apart. Below sm More's menu, whose element
      // stays in the slot while the selection empties it, takes no place there.
      const place = await selectionBarPlace(page);
      expect(place.gap, "the slot's gap").toBeGreaterThan(0);
      expect(place, 'the selection bar in its slot').toEqual({
        gap: place.gap,
        start: 0,
        spaces: [place.gap, place.gap],
      });
      // The row's checkbox clears it, and below sm the pager comes back in its place.
      await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
      await expect(page.locator('tm-search-host [data-tm-selection-count]')).toHaveCount(0);
      expect(await controlBoxes(page), 'once the selection clears').toEqual(base);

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
  // Clear takes a tap and the page stays. From sm the flow taps there, as a
  // user would, and the selection clears.
  test("the selection bar's Clear takes a tap, and the page stays (1440)", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
    await warmUp(page, '/1');
    await openAt(page, '/1/customers?view=grid', 'customers', 1440);
    await tapClear(page);
  });

  // Row 2 below sm (spec 0030 §3.2): idle, the leading group holds More, into
  // which Refresh, the view toggle and a tree's Tree/List toggle fold, and the
  // trailing group is the pager alone, the two apart on one line; with rows
  // selected, the selection bar in its full form (the count, the labelled
  // Actions and Clear) takes the whole row, the pager gone, and Clear takes a
  // tap, which brings the pager back. A paged list and a browse tree, at a
  // small phone's width, a common phone's and the widest below sm.
  for (const { name, url, segment, toggles } of [
    { name: 'a paged list', url: '/1/customers?view=grid', segment: 'customers', toggles: 2 },
    { name: 'a browse tree', url: '/1/centers?view=grid', segment: 'centers', toggles: 4 },
  ] as const) {
    for (const width of [360, 390, 575] as const) {
      test(`below sm, row 2 holds More and the pager, and a selection takes the whole row (${name}, ${width})`, async ({
        page,
        cast,
      }) => {
        await signInAs(page, cast.user);
        // The worker caches the shell first, so the page's chunks come from it, never a cold fetch.
        await warmUp(page, '/1');
        await openAt(page, url, segment, width);

        // --- Idle: the trailing group is the pager alone, apart from the leading group, all within the row ---
        const idle = await rowTwo(page);
        expect(idle.end, 'the trailing group').toEqual(['tm-pager']);
        expect(idle.clipped, 'the items the row clips').toEqual([]);
        expect(idle.overlap, "the leading group's overlap with the pager").toBe(0);
        expect(await controlBoxes(page)).toEqual(
          expect.objectContaining({ refresh: null, view: null }),
        );

        // --- More holds Refresh and the folded toggles' choices ---
        await page.locator('tm-search-host [data-tm-more]').click();
        await expect(page.getByRole('menuitemradio')).toHaveCount(toggles);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menuitemradio')).toHaveCount(0);

        // --- Selected: the bar alone, in its full form, within the row ---
        await gridRows(page).first().locator('[data-tm-checkcell] [role="checkbox"]').click();
        await expect(page.locator('tm-search-host [data-tm-selection-count]')).toBeVisible();
        await expect(page.locator('tm-search-host tm-pager')).toHaveCount(0);
        const selected = await rowTwo(page);
        expect(selected.end, 'the trailing group while rows are selected').toEqual([]);
        expect(selected.clipped, 'the items the row clips while rows are selected').toEqual([]);
        await expect(page.locator('tm-search-host [data-tm-selection-actions]')).toHaveText(/\S/);

        // --- Clear takes a tap, the page stays, and the pager comes back where it was ---
        await tapClear(page);
        await expect(page.locator('tm-search-host tm-pager')).toBeVisible();
        expect(await rowTwo(page), 'once the selection clears').toEqual(idle);
      });
    }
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

  test("a tree's grid and tiles lie on the page's grey, edge to edge under a line, the name leading the grid (1440)", async ({
    page,
    cast,
  }) => {
    await signInAs(page, cast.user);
    await warmUp(page, '/1');
    await openAt(page, '/1/centers', 'centers', 1440);
    const headers = page.locator('tm-search-tree-grid [role="columnheader"][data-key]');
    expect(
      await headers.evaluateAll((all) => all.slice(0, 2).map((h) => h.getAttribute('data-key'))),
    ).toEqual(['Name', 'Code']);

    // --- The grid: the grey is the stop its background ends on, under the header row's height ---
    const grey = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.background = 'var(--surface-subtle)';
      document.body.append(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    const scroller = page.locator('tm-search-tree-grid .tm-grid__scroller');
    expect(await scroller.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(grey);

    // --- The tiles, by their address: the toggle would save them as the user's preference, which other flows read ---
    await openAt(page, '/1/centers?view=tiles', 'centers', 1440);
    const list = page.locator('tm-search-tree-tiles tm-tiles');
    await expect(tiles(page).first()).toBeVisible();
    const drawn = await list.evaluate((el) => {
      const row = el.querySelector('.tm-tiles__item')!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        background: style.backgroundColor,
        line: style.borderBlockStartStyle,
        // Every row fits, so no scrollbar shows, and none has its room kept.
        spare: [Math.round(row.left - box.left), Math.round(box.right - row.right)],
      };
    });
    expect(drawn).toEqual({ background: grey, line: 'solid', spare: [0, 0] });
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
