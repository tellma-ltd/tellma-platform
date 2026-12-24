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

/** How many times each key is pressed for a figure. */
const KEY_PRESSES = 20;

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

/** Scrolls a settled page's scroller on the slowed CPU and records the scroll's figures, with any further conditions of its own. */
async function probeScroll(
  page: Page,
  name: string,
  scroller: Locator,
  scroll: MeasuredScroll,
  more: Readonly<Record<string, string>> = {},
): Promise<void> {
  const cpu = await slowCpu(page);
  const { longestFrames, responses, longTasks } = await measureScroll(page, scroller, scroll);
  const stated = await conditions(page, cpu);
  await cpu.restore();
  recordFigures(test.info(), {
    probe: name,
    conditions: { ...stated, scroll: 'a screen a step, each from a page at rest', ...more },
    figures: [
      { name: 'Longest frame of a step', unit: 'ms', samples: longestFrames },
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

/** One key's figures: each press's time to paint, and whether it scrolled the grid. */
interface KeyPress {
  /** From the browser's receipt of the key to the end of the frame that shows the focus, in ms. */
  readonly ms: number;
  /** Whether the grid scrolled to keep the focus in view. */
  readonly scrolled: boolean;
}

/** Presses a key from the active cell on, and times the focus's arrival on another row. */
async function pressKey(page: Page, key: string): Promise<KeyPress> {
  const offset = (): Promise<number> => gridScroller(page).evaluate((grid) => grid.scrollTop);
  const before = await offset();
  const row = await activeCell(page).getAttribute('data-row');
  // The feedback is the focus on a cell of another row, wherever the key goes.
  await armPaintProbe(page, { selector: `[data-tm-cell]:focus:not([data-row="${row}"])` });
  await page.keyboard.press(key);
  const ms = await keyToPaint(page);
  // The next key meets a page at rest, as a reader's does.
  await appStable(page);
  return { ms, scrolled: (await offset()) !== before };
}

/** Navigates a settled grid with the keyboard on the slowed CPU and records the keys' figures. */
async function probeKeys(page: Page, name: string): Promise<void> {
  await cell(page, 0, 1).click();
  await expect(cell(page, 0, 1)).toBeFocused();
  await appStable(page);
  const cpu = await slowCpu(page);

  // --- ArrowDown: from the first row through the view, then on until enough presses scrolled ---
  // The two are different work, so they are different figures.
  const arrows: KeyPress[] = [];
  while (arrows.filter(({ scrolled }) => scrolled).length < KEY_PRESSES) {
    // A bound on a grid that never scrolls: the view holds far fewer rows than this.
    expect(arrows.length, 'ArrowDown scrolls the grid once it leaves the view').toBeLessThan(100);
    arrows.push(await pressKey(page, 'ArrowDown'));
  }

  // --- PageDown, every press of which scrolls ---
  const pages: KeyPress[] = [];
  for (let press = 0; press < KEY_PRESSES; press++) {
    pages.push(await pressKey(page, 'PageDown'));
  }

  const stated = await conditions(page, cpu);
  await cpu.restore();
  const figure = (name: string, presses: readonly KeyPress[]): PerformanceFigure => ({
    name,
    unit: 'ms',
    samples: presses.map(({ ms }) => ms),
    limit: { value: KEY_TO_PAINT_MS, rule: 'target' },
  });
  recordFigures(test.info(), {
    probe: name,
    conditions: stated,
    figures: [
      figure(
        'ArrowDown to paint, within the view',
        arrows.filter(({ scrolled }) => !scrolled),
      ),
      figure(
        'ArrowDown to paint, scrolling by a row',
        arrows.filter(({ scrolled }) => scrolled),
      ),
      figure('PageDown to paint', pages),
    ],
  });
}

/** What a scroller of this file's own does with a wheel. */
interface OwnScroller {
  /** Its content's height, in screens. */
  readonly screens: number;
  /** How many frames after a scroll its cells come into view: the frames it stands blank for. At 0 its cells are everywhere. */
  readonly blankFrames: number;
  /** In how many frames it goes a wheel's distance: 1 is at once. */
  readonly glideFrames: number;
}

/** The page-side record of a scroller of this file's own. */
interface OwnScrollerWindow {
  /** From the browser's receipt of the last wheel until the scroller stood where it sent it, cells in view, in ms. */
  tmOwnScrollerReady?: number;
}

/**
 * Puts a scroller whose timing is known over the page: a screen of cells
 * that follows the scroll a known number of frames late, or a scroll that
 * takes a known number of frames to arrive.
 */
async function openOwnScroller(page: Page, options: OwnScroller): Promise<Locator> {
  await openFlatGrid(page);
  await page.evaluate(({ screens, blankFrames, glideFrames }) => {
    const height = 300;
    const scroller = document.createElement('div');
    scroller.dataset['testid'] = 'own-scroller';
    scroller.style.cssText =
      'position:fixed;top:0;left:0;z-index:2147483647;overflow:auto;background:white;' +
      `width:400px;height:${height}px;`;
    const content = document.createElement('div');
    content.style.cssText = `position:relative;overflow:hidden;height:${height * screens}px;`;
    const cells = document.createElement('div');
    cells.className = 'own-cell';
    // A screen of cells that has to follow the scroll, or cells all the way down.
    const cellsHeight = blankFrames > 0 ? `${height}px` : '100%';
    cells.style.cssText = `position:absolute;top:0;left:0;right:0;height:${cellsHeight};`;
    content.append(cells);
    scroller.append(content);
    document.body.append(scroller);

    let wheelAt = 0;
    const after = (frames: number, run: () => void): void => {
      if (frames === 0) {
        run();
      } else {
        requestAnimationFrame(() => after(frames - 1, run));
      }
    };
    const ready = (): void => {
      (window as OwnScrollerWindow).tmOwnScrollerReady = performance.now() - wheelAt;
    };
    scroller.addEventListener('scroll', () => {
      if (blankFrames > 0) {
        after(blankFrames, () => {
          cells.style.top = `${scroller.scrollTop}px`;
          ready();
        });
      } else if (glideFrames === 1) {
        ready();
      }
    });
    scroller.addEventListener(
      'wheel',
      (event) => {
        wheelAt = event.timeStamp;
        if (glideFrames > 1) {
          event.preventDefault();
          for (let part = 1; part <= glideFrames; part++) {
            after(part, () => {
              scroller.scrollBy(0, event.deltaY / glideFrames);
              if (part === glideFrames) {
                ready();
              }
            });
          }
        }
      },
      { passive: false },
    );
  }, options);
  return page.getByTestId('own-scroller');
}

/** Scrolls a scroller of this file's own down a screen, and returns the probe's response beside the time it was ready. */
async function probeOwnScroller(
  page: Page,
  options: OwnScroller,
): Promise<{ readonly response: number; readonly ready: number }> {
  const scroller = await openOwnScroller(page, options);
  const { responses } = await measureScroll(page, scroller, {
    content: '.own-cell',
    steps: [{ across: 0, down: 1 }],
    timeout: 5_000,
  });
  const ready = await page.evaluate(() => (window as OwnScrollerWindow).tmOwnScrollerReady!);
  return { response: responses[0]!, ready };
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
    // The story gives every third row a photo. A tile that arrives while it scrolls holds its photo
    // back until the scroll is over, so each step waits for its own: their work then counts in the
    // long tasks and never in the next step's response.
    const photosShown = (): Promise<void> =>
      expect
        .poll(
          () =>
            grid.locator('[role="gridcell"]').evaluateAll((tiles) => {
              const withPhoto = tiles.filter(
                (tile) =>
                  Number(tile.closest<HTMLElement>('[data-index]')!.dataset['index']) % 3 === 0,
              );
              const shown = withPhoto.filter((tile) => tile.querySelector('img')?.complete);
              return withPhoto.length > 0 ? withPhoto.length - shown.length : -1;
            }),
          { message: 'the photos still to show in the tiles', timeout: 30_000 },
        )
        .toBe(0);
    await probeScroll(
      page,
      'Tiles, scroll',
      grid,
      { content: '[role="gridcell"]', steps: DOWN_AND_BACK, settled: photosShown },
      {
        photos:
          'a tile counts as shown with its placeholder; on the way back the tiles seen before show their photos at once',
      },
    );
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

  test('a scroll is not answered while its cells are blank', async ({ page }) => {
    const { response, ready } = await probeOwnScroller(page, {
      screens: 10,
      blankFrames: 5,
      glideFrames: 1,
    });
    expect(response).toBeGreaterThanOrEqual(ready);
  });

  test('a scroll is not answered part of the way', async ({ page }) => {
    // Its cells are in view in every frame, so the distance alone holds the answer back.
    const { response, ready } = await probeOwnScroller(page, {
      screens: 10,
      blankFrames: 0,
      glideFrames: 5,
    });
    expect(response).toBeGreaterThanOrEqual(ready);
  });

  test('a scroll that its end cuts short is answered there', async ({ page }) => {
    const { response, ready } = await probeOwnScroller(page, {
      screens: 1.5,
      blankFrames: 0,
      glideFrames: 1,
    });
    expect(response).toBeGreaterThanOrEqual(ready);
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
