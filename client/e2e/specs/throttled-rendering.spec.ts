// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test, type Locator, type Page } from '@playwright/test';

import { MID_TIER_SLOWDOWN, slowCpu, type SlowedCpu } from '../support/cpu-throttle';
import { activeCell, cell, gotoGrid, gridScroller } from '../support/grid';
import { armPaintProbe, keyToPaint } from '../support/paint-probe';
import { recordFigures, type PerformanceFigure } from '../support/performance-figures';
import { measureScroll, type MeasuredScroll } from '../support/scroll-probe';
import { appStable } from '../support/settle';
import { storyUrl } from '../support/story-map';

// The windowed components on a mid-tier phone's CPU, four times slower (spec
// 0004 §16): the flat grid, the expanded tree grid, the tiles and the pivot
// under scroll, and the two grids under the keyboard. Every probe reports and
// none judges a time: the figures establish what the nightly's runner gives
// before any becomes a gate. What fails a probe is measuring nothing: a
// throttle that did not slow the page, a scroll no frame showed, a key no
// frame painted.
//
// They carry a tag of their own beside @perf, `@throttled`, because their
// figures are only comparable when nothing else runs on the machine: the
// nightly tier leaves them out of its parallel battery and runs them after
// it, on one worker.

/** The longest main-thread task a scroll may run, in ms. */
const LONG_TASK_MS = 50;

/** The longest a navigation key may take to reach the screen, in ms. */
const KEY_TO_PAINT_MS = 16;

/** How many screens each scroll goes one way before it comes back or turns. */
const SCREENS = 20;

/** Down by so many screens, then back up: the grids' and the tiles' scroll. */
const DOWN_AND_BACK: MeasuredScroll['steps'] = [
  ...Array.from({ length: SCREENS }, () => ({ across: 0, down: 1 })),
  ...Array.from({ length: SCREENS }, () => ({ across: 0, down: -1 })),
];

/** Down, then sideways: the pivot also windows its columns. */
const DOWN_AND_ACROSS: MeasuredScroll['steps'] = [
  ...Array.from({ length: SCREENS }, () => ({ across: 0, down: 1 })),
  ...Array.from({ length: SCREENS }, () => ({ across: 1, down: 0 })),
];

/** The conditions every probe of this file states with its figures. */
async function conditions(page: Page, cpu: SlowedCpu): Promise<Record<string, string>> {
  // Angular publishes its debugging helpers on `window.ng` in development builds alone.
  const development = await page.evaluate(() => 'ng' in window);
  return {
    browser: `Chromium ${page.context().browser()!.version()}`,
    build: development ? 'development' : 'production',
    'CPU slowdown': `${MID_TIER_SLOWDOWN}x asked, ${cpu.measured.toFixed(1)}x measured`,
  };
}

/** Scrolls a settled page's scroller on the slowed CPU and records the scroll's figures. */
async function probeScroll(
  page: Page,
  name: string,
  scroller: Locator,
  scroll: MeasuredScroll,
): Promise<void> {
  const cpu = await slowCpu(page);
  const { frameIntervals, responses, longTasks } = await measureScroll(page, scroller, scroll);
  const stated = await conditions(page, cpu);
  await cpu.restore();
  recordFigures(test.info(), {
    probe: name,
    conditions: stated,
    figures: [
      { name: 'Frame interval', unit: 'ms', samples: frameIntervals },
      { name: 'Wheel to painted frame', unit: 'ms', samples: responses },
      {
        name: 'Long tasks',
        unit: 'ms',
        samples: longTasks,
        limit: { value: LONG_TASK_MS, rule: 'target' },
        none: 'no task over 50 ms',
      },
    ],
  });
}

/** Presses a key some times from the active cell on, and returns each press's key-to-paint time. */
async function pressKeys(page: Page, key: string, times: number): Promise<number[]> {
  const samples: number[] = [];
  for (let press = 0; press < times; press++) {
    const row = await activeCell(page).getAttribute('data-row');
    // The feedback is the focus on a cell of another row, wherever the key goes.
    await armPaintProbe(page, { selector: `[data-tm-cell]:focus:not([data-row="${row}"])` });
    await page.keyboard.press(key);
    samples.push(await keyToPaint(page));
    // The next key meets a page at rest, as a reader's does.
    await appStable(page);
  }
  return samples;
}

/** Navigates a settled grid with the keyboard on the slowed CPU and records the keys' figures. */
async function probeKeys(page: Page, name: string): Promise<void> {
  await cell(page, 0, 1).click();
  await expect(cell(page, 0, 1)).toBeFocused();
  await appStable(page);

  const cpu = await slowCpu(page);
  const limit = { value: KEY_TO_PAINT_MS, rule: 'target' } as const;
  const figures: PerformanceFigure[] = [];
  for (const [key, times] of [
    ['ArrowDown', 20],
    ['PageDown', 20],
  ] as const) {
    figures.push({
      name: `${key} to paint`,
      unit: 'ms',
      samples: await pressKeys(page, key, times),
      limit,
    });
  }
  const stated = await conditions(page, cpu);
  await cpu.restore();
  recordFigures(test.info(), { probe: name, conditions: stated, figures });
}

/** Opens the flat grid's story, 100,000 rows of twelve columns, settled. */
async function openFlatGrid(page: Page): Promise<void> {
  await gotoGrid(page, 'grid-readonly');
  await expect(gridScroller(page)).toHaveAttribute('aria-rowcount', '100001');
  await appStable(page);
}

/** Opens the tree grid's story, 21,000 rows fully expanded, settled. */
async function openTreeGrid(page: Page): Promise<void> {
  await gotoGrid(page, 'tree-grid-large');
  await expect(gridScroller(page)).toHaveAttribute('aria-rowcount', '21001');
  await expect(page.locator('[data-tm-expander]').first()).toBeVisible();
  await appStable(page);
}

test.describe('on a CPU slowed four times @perf @throttled', () => {
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'The CPU throttle and long tasks are Chromium’s alone.');
    // A slow run is a figure, never a failure: the limit only ends a probe that hangs.
    test.setTimeout(300_000);
  });

  test('the flat grid scrolls', async ({ page }) => {
    await openFlatGrid(page);
    await probeScroll(page, 'Flat grid, scroll', gridScroller(page), {
      content: '[data-tm-cell]',
      steps: DOWN_AND_BACK,
    });
  });

  test('the expanded tree grid scrolls', async ({ page }) => {
    await openTreeGrid(page);
    await probeScroll(page, 'Expanded tree grid, scroll', gridScroller(page), {
      content: '[data-tm-cell]',
      steps: DOWN_AND_BACK,
    });
  });

  test('the tiles scroll', async ({ page }) => {
    await page.goto(storyUrl('tiles-large'));
    const grid = page.getByTestId('tiles-large').locator('[role="grid"]');
    await expect(grid.locator('[role="gridcell"]').first()).toBeVisible();
    await appStable(page);
    await probeScroll(page, 'Tiles, scroll', grid, {
      content: '[role="gridcell"]',
      steps: DOWN_AND_BACK,
    });
  });

  test('the pivot scrolls, down and across', async ({ page }) => {
    await page.goto(storyUrl('pivot-large'));
    const pivot = page.getByTestId('pivot-large');
    await expect(pivot.getByRole('treegrid')).toHaveAttribute('aria-rowcount', '1001');
    await appStable(page);
    await probeScroll(page, 'Pivot, scroll', pivot.locator('.tm-pivot__scroller'), {
      content: 'td.tm-pivot__value',
      steps: DOWN_AND_ACROSS,
    });
  });

  test('the flat grid follows the keyboard', async ({ page }) => {
    await openFlatGrid(page);
    await probeKeys(page, 'Flat grid, keyboard');
  });

  test('the expanded tree grid follows the keyboard', async ({ page }) => {
    await openTreeGrid(page);
    await probeKeys(page, 'Expanded tree grid, keyboard');
  });

  // --- A probe that measures nothing fails ---

  test('a throttle that does not slow the page fails its probe', async ({ page }) => {
    await openFlatGrid(page);
    // The browser is asked for no slowdown, where the probe expects its four times.
    await expect(slowCpu(page, 1, MID_TIER_SLOWDOWN)).rejects.toThrow(
      /The CPU throttle was not applied/,
    );
  });

  test('a scroll that no frame shows fails its probe', async ({ page }) => {
    await openFlatGrid(page);
    // The grid is at its top already, so a wheel up moves nothing.
    await expect(
      measureScroll(page, gridScroller(page), {
        content: '[data-tm-cell]',
        steps: [{ across: 0, down: -1 }],
        timeout: 1_000,
      }),
    ).rejects.toThrow(/No frame showed the scroll of step 1/);
  });

  test('a key that paints nothing fails its probe', async ({ page }) => {
    await openFlatGrid(page);
    await cell(page, 0, 1).click();
    await expect(cell(page, 0, 1)).toBeFocused();
    // The active row is the first, so the key has nowhere to go.
    await armPaintProbe(page, { selector: '[data-tm-cell]:focus:not([data-row="0"])' });
    await page.keyboard.press('ArrowUp');
    await expect(keyToPaint(page, 1_000)).rejects.toThrow(/a frame painted the key/);
  });
});
