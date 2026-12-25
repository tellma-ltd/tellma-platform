// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  DASHBOARD,
  GRID_GAP,
  GRID_ROW,
  type StoredDashboard,
  boxesOf,
  dashboardAction,
  deleteDashboards,
  headerSettled,
  holdRuns,
  pinAssignmentTimes,
  recordTileRuns,
  saveSalesOverview,
  tilesSettled,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import { type AcmeShift, describeShifts, recordShifts, settledShifts } from '../support/layout';
import { switchLanguage } from '../support/reports';
import { type Box, restoreLanguage, storedLanguage } from '../support/shell';

// The dashboard's stable layout (spec 0035 §8, §18's UI rules), over the
// real server: every tile keeps its box, and each report tile its status
// line, across the skeleton the open draws while the runs are held, the
// data that replaces it, a silent refresh the scheduler starts under
// Playwright's clock, a silent refresh that fails, a forced refresh that
// fails, and a language switch, where the boxes mirror; and the page never
// shifts, but for the header band that appears when the record lands
// (spec 0035 §12.3), whose fields draw before anything is measured. A tile
// is nine 30 px rows high, 10 px apart, whatever it shows.
// The grid lays the tiles side by side from a column 768 px wide, and one
// above another in reading order below it; from 1,920 px it is a centred
// column 1,600 px wide, and present mode lifts the cap. The pull-request
// tier checks the widths the flows' users meet most, 1,440 px in English
// and 390 px in Arabic, and 1,920 px for the cap; the nightly tier every
// width in both languages. Each flow saves "Sales overview" of its own,
// refreshed every minute, and deletes it when it ends; the preference and
// locale writes the page sends are held, a switched language is put back
// and read back, and the open assignments read as two hours old, so the
// assignments tile's relative times keep their text as the clock moves.

/** A report tile's status line, which holds its row before the first result. */
const STATUS = `${DASHBOARD.tile} .tm-dashboard-tile__status`;

/** The height of a tile nine rows high. */
const NINE_ROWS = 9 * GRID_ROW + 8 * GRID_GAP;

/** The width of the grid's centred column. */
const COLUMN_CAP = 1600;

/** The widths the layout is checked at, and the language each is checked in on pull requests. */
const WIDTHS: readonly { readonly width: number; readonly pr: AcmeLanguage | null }[] = [
  { width: 390, pr: 'ar' },
  { width: 768, pr: null },
  { width: 992, pr: null },
  { width: 1440, pr: 'en' },
  { width: 1920, pr: 'en' },
  { width: 2560, pr: null },
];

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/** The shared administrator's stored language as the flow found it; `undefined` until it is read. */
let language: string | null | undefined;

/**
 * The tiles' boxes.
 *
 * @param page - The page.
 * @returns The boxes, in DOM order.
 */
function measure(page: Page): Promise<Box[]> {
  return boxesOf(page.locator(DASHBOARD.tile));
}

/**
 * A box as a shift's source gives it, `x,y widthxheight`, parsed.
 *
 * @param rect - The box's text.
 * @returns The box.
 */
function parseRect(rect: string): Box {
  const [x, y, width, height] = rect.split(/[, x]/).map(Number) as [number, number, number, number];
  return { x, y, width, height };
}

/**
 * Whether a shift's source is the body band moving down: the header band
 * appearing above it as the record lands.
 *
 * @param source - The shift's source.
 * @returns Whether it is.
 */
function isBandAppearing(source: AcmeShift['sources'][number]): boolean {
  return (
    source.node.startsWith('section.tm-details__band') &&
    parseRect(source.currentRect).y > parseRect(source.previousRect).y
  );
}

/**
 * Whether a box lies within another, to a pixel.
 *
 * @param inner - The box.
 * @param outer - The box that may hold it.
 * @returns Whether it does.
 */
function within(inner: Box, outer: Box): boolean {
  return (
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.width <= outer.x + outer.width + 1 &&
    inner.y + inner.height <= outer.y + outer.height + 1
  );
}

/**
 * Whether a shift's source is one a report tile's status line moved: it
 * lies in the line's tile, below the line, and moved down by the line's
 * growth from the skeleton to the data, keeping its inline place.
 *
 * @param source - The shift's source.
 * @param tiles - The tiles' boxes.
 * @param statuses - The status lines' boxes, as the skeleton and the data drew them.
 * @returns Whether the status line accounts for the move.
 */
function byStatusGrowth(
  source: AcmeShift['sources'][number],
  tiles: readonly Box[],
  statuses: Record<string, Box[]>,
): boolean {
  const before = parseRect(source.previousRect);
  const after = parseRect(source.currentRect);
  return (statuses['skeleton'] ?? []).some((line, index) => {
    const grown = statuses['data']![index]!.height - line.height;
    return (
      grown > 0 &&
      tiles.some((tile) => within(line, tile) && within(before, tile)) &&
      before.y >= line.y + line.height - 1 &&
      Math.abs(after.x - before.x) <= 1 &&
      Math.abs(after.y - before.y - grown) <= 1
    );
  });
}

/**
 * The boxes of the tiles and the report tiles' status lines, from the grid's
 * block start and the inline start of its language, so a language whose
 * title row is taller moves none of them. Each offset is taken from the
 * unrounded boxes and rounded after, so a grid whose columns fall on half
 * pixels rounds its two mirrored layouts alike.
 *
 * @param page - The page.
 * @param rtl - Whether the language reads right to left.
 * @returns The boxes, in DOM order.
 */
function inGrid(page: Page, rtl: boolean): Promise<Box[]> {
  return page.locator(DASHBOARD.grid).evaluate(
    (grid, { selector, rtl }) => {
      const outer = grid.getBoundingClientRect();
      return [...document.querySelectorAll(selector)].map((part) => {
        const box = part.getBoundingClientRect();
        return {
          x: Math.round(rtl ? outer.right - box.right : box.left - outer.left),
          y: Math.round(box.top - outer.top),
          width: Math.round(box.width),
          height: Math.round(box.height),
        };
      });
    },
    { selector: `${DASHBOARD.tile}, ${STATUS}`, rtl },
  );
}

/**
 * The grid's box, the box inside its padding that the tiles fill, and the
 * band's box, which the grid's column is centred in.
 *
 * @param page - The page.
 * @returns The three, rounded to the pixel.
 */
function columnAndBand(
  page: Page,
): Promise<{ readonly grid: Box; readonly tiles: Box; readonly band: Box }> {
  return page.locator(DASHBOARD.grid).evaluate((grid) => {
    const round = (rect: { x: number; y: number; width: number; height: number }): Box => ({
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    });
    const outer = grid.getBoundingClientRect();
    const style = getComputedStyle(grid);
    const start = parseFloat(style.paddingLeft);
    const end = parseFloat(style.paddingRight);
    return {
      grid: round(outer),
      tiles: round({
        x: outer.x + start,
        y: outer.y,
        width: outer.width - start - end,
        height: outer.height,
      }),
      band: round(grid.parentElement!.getBoundingClientRect()),
    };
  });
}

test.describe('the dashboard geometry', () => {
  test.beforeEach(async ({ page, cast }) => {
    // Unread until this flow reads it, so a failed read restores nothing.
    language = undefined;
    // The assignments tile's relative times hold their text while the flow moves the clock on.
    await pinAssignmentTimes(page.context());
    client = await openTenant(page, cast.admin);
    language = await storedLanguage(page.context());
    await holdUserWrites(page.context());
    saved = await saveSalesOverview(page, client, { refreshMinutes: 1 });
  });

  // Each step runs however the one before it ends: the held writes are released and the language
  // goes back even when the delete or the release fails.
  test.afterEach(async ({ page }) => {
    const context = page.context();
    try {
      if (saved !== null && !page.isClosed()) {
        await deleteDashboards(page, client, [saved.id]);
        saved = null;
      }
    } finally {
      try {
        if (!page.isClosed()) {
          await releaseUserWrites(page);
        }
      } finally {
        if (language !== undefined) {
          await restoreLanguage(context, language);
        }
      }
    }
  });

  test('the tiles keep their boxes across the skeleton, the data, a silent refresh and two failures, with no shift', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await recordShifts(page);
    await page.clock.install();
    const runs = await holdRuns(page.context());
    const sent = await recordTileRuns(page.context());
    const statuses: Record<string, Box[]> = {};

    // --- The skeleton, every run held ---
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
    await expect.poll(() => runs.held()).toBe(2);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(2);
    // The header band's chunks may land after the runs are sent: the body is measured once it settles.
    await headerSettled(page);
    // The shifts so far are the page's arrival around the tiles, which a test of its own pins.
    const arrival = await settledShifts(page);
    const skeleton = await measure(page);
    expect(skeleton).toHaveLength(3);
    expect(
      skeleton.map((box) => box.height),
      'tiles nine rows high',
    ).toEqual([NINE_ROWS, NINE_ROWS, NINE_ROWS]);
    statuses['skeleton'] = await boxesOf(page.locator(STATUS));
    const grid = (await boxesOf(page.locator(DASHBOARD.grid)))[0]!;

    // --- The data ---
    await runs.release();
    await tilesSettled(page);
    expect(await measure(page), 'the data against the skeleton').toEqual(skeleton);
    statuses['data'] = await boxesOf(page.locator(STATUS));
    const landing = await settledShifts(page);

    // --- A silent refresh the scheduler starts a minute on: while its runs are held, the output stays ---
    runs.hold();
    await page.clock.fastForward('01:05');
    await expect.poll(() => runs.held()).toBe(2);
    expect(sent).toHaveLength(4);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(0);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__body--reloading`)).toHaveCount(0);
    expect(await measure(page), 'during a silent refresh').toEqual(skeleton);
    await runs.release();
    await tilesSettled(page);
    expect(await measure(page), 'after a silent refresh').toEqual(skeleton);

    // --- A silent refresh that fails: the held output stays ---
    await runs.fail();
    await page.clock.fastForward('01:05');
    await expect.poll(() => sent.length).toBeGreaterThanOrEqual(6);
    await tilesSettled(page);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(0);
    expect(await measure(page), 'after a failed silent refresh').toEqual(skeleton);

    // --- A forced refresh that fails: each report tile shows its failure in its box ---
    await dashboardAction(page, 'dashboard.refresh').click();
    await expect(page.locator(`${DASHBOARD.tile} tm-report-host[data-status="error"]`)).toHaveCount(
      2,
    );
    expect(await measure(page), 'after a failed forced refresh').toEqual(skeleton);
    const shifts = await settledShifts(page);

    // --- Every shift is the status lines' own: none after the data, and the data's moves only what sits below a status line by its growth ---
    const later = shifts.slice(landing.length);
    expect(
      later.map((shift) => shift.value),
      `after the data: ${describeShifts(later)}`,
    ).toEqual([]);
    const data = landing.slice(arrival.length);
    const strays = data.filter(
      (shift) => !shift.sources.every((source) => byStatusGrowth(source, skeleton, statuses)),
    );
    expect(
      strays.map((shift) => shift.value),
      `the data's shifts not caused by a status line: ${describeShifts(strays)}`,
    ).toEqual([]);
    // The arrival's shifts outside the grid are the next test's; inside it, none.
    const inTiles = arrival.filter((shift) =>
      shift.sources.some((source) => within(parseRect(source.previousRect), grid)),
    );
    expect(
      inTiles.map((shift) => shift.value),
      `the arrival's shifts inside the grid: ${describeShifts(inTiles)}`,
    ).toEqual([]);

    // The status line keeps one text line's height from the skeleton bar to the time, so the
    // body below it stays put when the data lands, and the page records no shift.
    expect(statuses['data'], 'the status lines with data, against the skeleton').toEqual(
      statuses['skeleton'],
    );
    expect(
      data.map((shift) => shift.value),
      describeShifts(data),
    ).toEqual([]);
  });

  test("the page's header keeps its rows, and its band its height, once the dashboard's record lands", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await recordShifts(page);
    const runs = await holdRuns(page.context());

    // --- The record, the runs held: the header's rows and the band drawn and settled ---
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
    await expect.poll(() => runs.held()).toBe(2);
    await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(2);
    await headerSettled(page);
    const shifts = await settledShifts(page);
    await runs.release();
    await tilesSettled(page);

    // --- The band's appearance as the record lands moves the body down, as the page's loading design draws it ---
    // The first shift that moves the body band down is that appearance; its band source alone is
    // allowed, and every other source of every shift is not.
    const appearance = shifts.findIndex((shift) => shift.sources.some(isBandAppearing));
    const departures = shifts
      .map((shift, index) => ({
        ...shift,
        sources: shift.sources.filter((source) => index !== appearance || !isBandAppearing(source)),
      }))
      .filter((shift) => shift.sources.length > 0);

    // The title row is held with the rest: the title replaces a placeholder of another width,
    // and the row's end slot keeps its place at the row's end.
    expect(
      departures.map((shift) => shift.value),
      describeShifts(departures),
    ).toEqual([]);
  });

  test('a silent refresh that fails marks the held numbers stale, in the same boxes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.clock.install();
    const runs = await holdRuns(page.context());
    runs.pass();
    const sent = await recordTileRuns(page.context());
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
    await tilesSettled(page);
    const loaded = await boxesOf(page.locator(`${DASHBOARD.tile}, ${STATUS}`));

    // --- The scheduler's next runs fail: the output stays, and the boxes with it ---
    await runs.fail();
    await page.clock.fastForward('01:05');
    await expect.poll(() => sent.length).toBeGreaterThanOrEqual(4);
    await tilesSettled(page);
    expect(await boxesOf(page.locator(DASHBOARD.tile))).toEqual(
      loaded.filter((_, index) => index % 2 === 0),
    );

    // The failed silent run marks each tile's held time stale, in the status line's own box.
    await expect(page.locator(`${DASHBOARD.tile} .tm-dashboard-tile__stale`)).toHaveCount(2);
    expect(await boxesOf(page.locator(`${DASHBOARD.tile}, ${STATUS}`))).toEqual(loaded);
  });

  test('a language switch keeps the boxes, their edges mirrored', async ({ page, lang }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
    await tilesSettled(page);
    const before = await inGrid(page, lang === 'ar');

    // --- The other language: the same boxes in the grid, measured from the language's own start ---
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await switchLanguage(page, lang, other);
    await tilesSettled(page);
    expect(await inGrid(page, other === 'ar')).toEqual(before);
  });

  for (const { width, pr } of WIDTHS) {
    for (const language of ['en', 'ar'] as const) {
      test(
        `at ${width} px in ${language === 'en' ? 'English' : 'Arabic'}, the tiles keep their boxes from the skeleton to the data, in the layout and the column the width takes`,
        { tag: pr === language ? [] : ['@nightly'] },
        async ({ page, lang }) => {
          test.skip(lang !== language, `This test runs in ${language} only.`);
          await page.setViewportSize({ width, height: 900 });
          const runs = await holdRuns(page.context());

          // --- The skeleton, then the data, in the same boxes ---
          await page.goto(`/1/dashboards/${saved!.id}?p.Year=2024`);
          await expect.poll(() => runs.held()).toBe(2);
          await headerSettled(page);
          const skeleton = await measure(page);
          await runs.release();
          await tilesSettled(page);
          expect(await measure(page), 'the data against the skeleton').toEqual(skeleton);

          // --- The layout: side by side from a 768 px column, else one above another in reading order ---
          const tiles = await boxesOf(page.locator(DASHBOARD.tile));
          const { grid, tiles: inner, band } = await columnAndBand(page);
          expect(tiles.every((box) => box.height === NINE_ROWS)).toBe(true);
          if (inner.width >= 768) {
            expect(tiles[0]!.y, 'the two report tiles side by side').toBe(tiles[1]!.y);
            expect(tiles[2]!.y).toBeGreaterThan(tiles[0]!.y);
          } else {
            expect(tiles.map((box) => [box.x, box.width])).toEqual(
              tiles.map(() => [inner.x, inner.width]),
            );
            expect(tiles.map((box) => box.y)).toEqual(
              [...tiles.map((box) => box.y)].sort((a, b) => a - b),
            );
          }
          expect(
            width < 768 ? inner.width < 768 : true,
            'a phone takes the one-column layout',
          ).toBe(true);
          expect(width >= 1440 ? inner.width >= 768 : true, 'a desktop takes the wide layout').toBe(
            true,
          );
          // Nothing scrolls sideways.
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
            ),
          ).toBe(true);

          // --- The column: the tiles capped at 1,600 px and centred once the band is wider; else the band's width ---
          // From 1,920 px the band is always wider than the capped column, so the cap is checked there.
          if (width >= 1920) {
            expect(band.width, 'the band is wider than the capped column').toBeGreaterThan(
              grid.width,
            );
          }
          if (band.width > grid.width) {
            expect(inner.width).toBe(COLUMN_CAP);
            const before = grid.x - band.x;
            const after = band.x + band.width - grid.x - grid.width;
            expect(Math.abs(before - after), 'the column centred').toBeLessThanOrEqual(1);

            // --- Present mode lifts the cap: the grid takes the band's whole width ---
            await dashboardAction(page, 'dashboard.present').click();
            await expect(page).toHaveURL(/[?&]present=/);
            await expect
              .poll(async () => {
                const presented = await columnAndBand(page);
                return [
                  presented.grid.width === presented.band.width,
                  presented.tiles.width > COLUMN_CAP,
                ];
              })
              .toEqual([true, true]);
            await page.keyboard.press('Escape');
            await expect(page).not.toHaveURL(/[?&]present=/);
            await expect.poll(async () => (await columnAndBand(page)).tiles.width).toBe(COLUMN_CAP);
          } else {
            expect(inner.width, 'no cap below 1,600 px of tiles').toBeLessThanOrEqual(COLUMN_CAP);
            expect(grid.width).toBe(band.width);
          }
        },
      );
    }
  }
});
