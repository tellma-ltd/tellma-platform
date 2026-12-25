// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { expect, test, type Locator, type Page } from '@playwright/test';

import { expectNoAxeViolations } from '../support/axe';
import { useExclusiveClipboard } from '../support/clipboard-lock';
import { appStable } from '../support/settle';
import { storyUrl } from '../support/story-map';

/**
 * Browser battery for tm-pivot: the axe floor in both themes and
 * directions; the five looks and their rules as computed in light, dark
 * and right-to-left; the keyboard, activation and the refusal; the real
 * clipboard; the sticky set at host widths; the outlines of forced
 * colors; and the large cube's text calls, which only rendered cells make.
 */

/** The styles story's pivot. */
function pivot(page: Page): Locator {
  return page.getByTestId('pivot');
}

/** A body row's header by its label. */
function rowHeader(page: Page, label: string): Locator {
  return pivot(page).getByRole('rowheader', { name: label, exact: true });
}

/** The value cell of a body row at a data column (from 0). */
function valueCell(page: Page, label: string, dataColumn: number): Locator {
  // The row header and the code attribute come first. A `has` locator is
  // matched inside each row, so it starts from the page, not the pivot.
  return pivot(page)
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: label, exact: true }) })
    .locator(`[role="gridcell"][aria-colindex="${3 + dataColumn}"]`);
}

/** Opens a story and waits for its first settled render. */
async function open(page: Page, id: string, options: Parameters<typeof storyUrl>[1] = {}): Promise<void> {
  await page.goto(storyUrl(id, options));
  await expect(page.getByRole('treegrid').first()).toBeVisible();
  await appStable(page);
}

/** What the looks are made of, as computed. */
interface Look {
  readonly background: string;
  readonly color: string;
  readonly weight: string;
  readonly fontStyle: string;
}

/** A cell's computed look. */
function lookOf(cell: Locator): Promise<Look> {
  return cell.evaluate((element) => {
    const style = getComputedStyle(element);
    const label = element.querySelector('.tm-pivot__label');
    return {
      background: style.backgroundColor,
      color: style.color,
      weight: style.fontWeight,
      fontStyle: label === null ? style.fontStyle : getComputedStyle(label).fontStyle,
    };
  });
}

/** A token resolved to a computed colour inside the pivot, where the theme applies. */
function tokenColor(page: Page, token: string): Promise<string> {
  return pivot(page).evaluate((host, name) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${name})`;
    host.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

test.describe('axe floor', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const dir of ['ltr', 'rtl'] as const) {
      test(`the pivot story is axe-clean, collapsed and expanded (${theme}, ${dir})`, async ({ page }) => {
        await open(page, 'pivot', { theme, dir });
        await expectNoAxeViolations(page);
        await page.getByTestId('pivot-expand-all').click();
        await expect(rowHeader(page, 'Olaya (direct)')).toBeVisible();
        await expectNoAxeViolations(page);
        await page.getByTestId('pivot-collapse-all').click();
        await expect(rowHeader(page, 'Olaya')).toHaveCount(0);
        await expectNoAxeViolations(page);
      });
    }
  }
});

test.describe('the looks', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const dir of ['ltr', 'rtl'] as const) {
      test(`each look draws from its tokens, the total ruled (${theme}, ${dir})`, async ({ page }) => {
        await open(page, 'pivot', { theme, dir });
        await page.getByTestId('pivot-expand-all').click();
        await appStable(page);
        const [sunken, card, strong, body, secondary, rule] = await Promise.all(
          ['--surface-sunken', '--surface-card', '--text-strong', '--text-body', '--text-secondary', '--border-strong'].map(
            (token) => tokenColor(page, token),
          ),
        );
        // The rows: total, subtotal-1, subtotal-2, phantom and leaf.
        expect(await lookOf(rowHeader(page, 'Total'))).toMatchObject({ background: sunken, color: strong, weight: '600' });
        expect(await lookOf(rowHeader(page, 'Riyadh'))).toMatchObject({ background: sunken, color: strong, weight: '600' });
        expect(await lookOf(rowHeader(page, 'Olaya'))).toMatchObject({ background: card, weight: '600' });
        expect(await lookOf(rowHeader(page, 'Olaya (direct)'))).toMatchObject({
          background: card,
          color: secondary,
          weight: '400',
          fontStyle: 'italic',
        });
        expect(await lookOf(rowHeader(page, 'Malaz'))).toMatchObject({ background: card, color: body, weight: '400' });
        // A value cell takes the stronger look: a leaf row in the Q1 total column.
        expect(await lookOf(valueCell(page, 'Malaz', 0))).toMatchObject({ weight: '400', background: card });
        expect(await lookOf(valueCell(page, 'Malaz', 6))).toMatchObject({ weight: '600', background: sunken });
        // The grand total's 2px rules: on its row's block-start edge, and on
        // its column's inline-start edge (the right edge in RTL).
        const rowRule = await valueCell(page, 'Total', 0).evaluate((element) => {
          const style = getComputedStyle(element, '::before');
          return { height: style.height, top: style.top, background: style.backgroundColor };
        });
        expect(rowRule).toEqual({ height: '2px', top: '0px', background: rule });
        // Data columns: Jan, Feb, Mar, Q1 total, Q2's months, Q2 total, then
        // Total, two measures each.
        const totalColumn = valueCell(page, 'Malaz', 2 * 8);
        const columnRule = await totalColumn.evaluate((element) => {
          const style = getComputedStyle(element, '::after');
          return { width: style.width, left: style.left, right: style.right };
        });
        expect(columnRule.width).toBe('2px');
        expect(dir === 'ltr' ? columnRule.left : columnRule.right).toBe('0px');
        // Figures read left to right and align physically right in either direction.
        const cell = valueCell(page, 'Malaz', 0);
        const [box, text] = await Promise.all([cell.boundingBox(), cell.locator('[dir="ltr"]').boundingBox()]);
        expect(box!.x + box!.width - (text!.x + text!.width)).toBeLessThan(12);
        // The row header sits on the reading side.
        const [host, header] = await Promise.all([pivot(page).boundingBox(), rowHeader(page, 'Riyadh').boundingBox()]);
        if (dir === 'ltr') {
          expect(Math.abs(header!.x - host!.x)).toBeLessThan(2);
        } else {
          expect(Math.abs(host!.x + host!.width - (header!.x + header!.width))).toBeLessThan(20);
        }
      });
    }
  }

  test('a value cell that drills shows the hover look; a refused one does not', async ({ page }) => {
    await open(page, 'pivot');
    const [hover, link, card] = await Promise.all([
      tokenColor(page, '--pivot-hover-bg'),
      tokenColor(page, '--pivot-link-text'),
      tokenColor(page, '--surface-card'),
    ]);
    // Malaz × Jan drills: both members are leaves.
    await valueCell(page, 'Malaz', 0).hover();
    expect(await lookOf(valueCell(page, 'Malaz', 0))).toMatchObject({ background: hover, color: link });
    expect(await valueCell(page, 'Malaz', 0).evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe(
      'underline',
    );
    // Olaya × Jan does not: Olaya has children.
    await page.getByTestId('pivot-expand-all').click();
    await valueCell(page, 'Olaya', 0).hover();
    expect(await lookOf(valueCell(page, 'Olaya', 0))).not.toMatchObject({ color: link });
    expect(await lookOf(valueCell(page, 'Olaya', 0))).toMatchObject({ background: card });
  });
});

test.describe('forced colors', () => {
  test('only the focused cell and a hovered one that drills have an outline', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await open(page, 'pivot');
    const outline = (cell: Locator) =>
      cell.evaluate((element) => {
        const { outlineStyle, outlineWidth, outlineColor } = getComputedStyle(element);
        return { outlineStyle, outlineWidth, outlineColor };
      });
    const highlight = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'Highlight';
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    });
    const ring = { outlineStyle: 'solid', outlineWidth: '2px', outlineColor: highlight };
    /** How many cells have an outline: forced colors paint a transparent one too. */
    const outlined = () =>
      pivot(page)
        .locator('.tm-pivot__cell')
        .evaluateAll((all) => all.filter((cell) => getComputedStyle(cell).outlineStyle !== 'none').length);

    // The focused cell's outline stands in for its focus ring.
    await rowHeader(page, 'Riyadh').click();
    await page.keyboard.press('ArrowDown');
    const focused = pivot(page).locator('.tm-pivot__cell:focus-visible');
    // The key shows the ring on the clicked cell first, then moves the focus.
    await expect.poll(() => outline(focused)).toEqual(ring);
    await expect.poll(outlined).toBe(1);

    // A hovered cell that drills has one as well, in place of its hover fill; a refused one has none.
    await valueCell(page, 'Malaz', 0).hover();
    await expect.poll(() => outline(valueCell(page, 'Malaz', 0))).toEqual(ring);
    await expect.poll(outlined).toBe(2);
    await valueCell(page, 'Olaya', 0).hover();
    await expect.poll(outlined).toBe(1);
  });
});

test.describe('the keyboard', () => {
  for (const dir of ['ltr', 'rtl'] as const) {
    test(`the arrows follow the reading direction and Enter drills (${dir})`, async ({ page }) => {
      await open(page, 'pivot', { dir });
      const next = dir === 'ltr' ? 'ArrowRight' : 'ArrowLeft';
      await rowHeader(page, 'Malaz').focus();
      await page.keyboard.press(next);
      await expect(pivot(page).getByRole('gridcell', { name: 'RUH-MZ' })).toBeFocused();
      await page.keyboard.press(next);
      await expect(valueCell(page, 'Malaz', 0)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pivot-activation')).toHaveText('12/11/0');
      await page.keyboard.press(next);
      await page.keyboard.press('ControlOrMeta+Enter');
      await expect(page.getByTestId('pivot-activation')).toHaveText('12/11/1 new tab');
      // Up past Olaya and Riyadh, then through the measure, month and
      // quarter headers; Alt+ArrowUp collapses Q1.
      for (let step = 0; step < 5; step++) {
        await page.keyboard.press('ArrowUp');
      }
      await expect(pivot(page).getByRole('columnheader', { name: 'Q1', exact: true })).toBeFocused();
      await page.keyboard.press('Alt+ArrowUp');
      await expect(pivot(page).getByRole('columnheader', { name: 'Q1', exact: true })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await expect(pivot(page).getByRole('columnheader', { name: 'Q1', exact: true })).toBeFocused();
      await expect(page.locator('.cdk-live-announcer-element')).toHaveText('Q1 collapsed');
    });
  }

  test('a refused cell explains itself in its tooltip and on Enter', async ({ page }) => {
    await open(page, 'pivot');
    const refusal = 'Only the finest cells open their rows in this report.';
    await rowHeader(page, 'Riyadh').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(valueCell(page, 'Riyadh', 0)).toBeFocused();
    await expect(page.locator('.tm-tooltip__panel')).toHaveText(refusal);
    await page.keyboard.press('Enter');
    await expect(page.locator('.cdk-live-announcer-element')).toHaveText(refusal);
    await expect(page.getByTestId('pivot-activation')).toHaveText('none');
    // A twisty click expands, announcing what it reveals.
    await rowHeader(page, 'Jeddah').locator('.tm-pivot__twisty').click();
    await expect(page.locator('.cdk-live-announcer-element')).toHaveText('Jeddah expanded, 2 rows');
  });
});

// A value its column cuts keeps its full text in its tooltip, and one shown in full has none,
// in every engine: an engine's ellipsis must not hide the cut from the check (spec 0034 §6.2).
test.describe('cut values', () => {
  test('@cross-engine a value a narrowed column cuts shows its full text in its tooltip; one shown in full shows none', async ({
    page,
  }) => {
    await open(page, 'pivot');
    const cell = valueCell(page, 'Malaz', 0);
    const panel = page.locator('.tm-tooltip__panel');

    // Section: at its fitted width the value shows in full, so focus gives it no tooltip: none
    // is there once the page settles, where the cut value's below shows by then.
    await rowHeader(page, 'Malaz').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(cell).toBeFocused();
    await appStable(page);
    await expect(panel).toHaveCount(0);
    const text = (await cell.textContent())!.trim();
    // What the value needs uncut, read while it shows in full: its text, padding and rule.
    const needed = await cell.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element.querySelector('.tm-pivot__text')!);
      const style = getComputedStyle(element);
      return (
        range.getBoundingClientRect().width +
        Number.parseFloat(style.paddingLeft) +
        Number.parseFloat(style.paddingRight) +
        Number.parseFloat(style.borderRightWidth)
      );
    });

    // Section: drag the measure's columns to their least width, which cuts the value.
    const handle = pivot(page).locator('[data-tm-resize="m0"]').first();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 300, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    // The pointer leaves the pivot: a cell under it would take the one tooltip a hover gives.
    await page.mouse.move(1, 1);
    await expect
      .poll(() => cell.evaluate((element) => element.getBoundingClientRect().width))
      .toBeLessThan(needed - 1);
    await appStable(page);

    // Section: focus coming back to the cut value shows its full text; so does a hover. Focus
    // must leave first: a second key before the first one's focus lands only moves it back.
    await page.keyboard.press('ArrowLeft');
    await expect(cell).not.toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(cell).toBeFocused();
    await appStable(page);
    await expect(panel).toHaveText(text, { timeout: 1 });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await rowHeader(page, 'Malaz').hover();
    await cell.hover();
    await expect(panel).toHaveText(text);
  });
});

test.describe('the clipboard', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });
  useExclusiveClipboard();

  test('Mod+C copies the focused cell’s full text', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The real clipboard is read through Chromium permissions.');
    await open(page, 'pivot');
    await rowHeader(page, 'Malaz').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    const text = (await valueCell(page, 'Malaz', 0).textContent())!.trim();
    await page.keyboard.press('ControlOrMeta+C');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  });
});

test.describe('sticky columns', () => {
  for (const width of [1280, 1024, 768, 375]) {
    test(`the sticky set follows 40% of the host at a ${width}px viewport`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await open(page, 'pivot');
      const host = (await pivot(page).boundingBox())!.width;
      // The rule over one attribute: the row header's default, then the
      // attribute's 96px, while they fit in 40% of the host.
      const rowHeaderWidth = host < 300 ? 120 : Math.min(280, Math.max(120, Math.round(0.4 * host)));
      const expected = host < 300 ? 0 : rowHeaderWidth + 96 <= 0.4 * host ? 2 : 1;
      const header = rowHeader(page, 'Riyadh');
      const code = pivot(page).getByRole('gridcell', { name: 'RUH', exact: true });
      const before = [(await header.boundingBox())!.x, (await code.boundingBox())!.x];
      await pivot(page).locator('.tm-pivot__scroller').evaluate((scroller) => {
        scroller.scrollLeft = 150;
      });
      await appStable(page);
      const after = [(await header.boundingBox())!.x, (await code.boundingBox())!.x];
      const stuck = [Math.abs(after[0] - before[0]) < 1, Math.abs(after[1] - before[1]) < 1];
      expect(stuck).toEqual([expected >= 1, expected >= 2]);
      await expect(header).toHaveClass(expected >= 1 ? /tm-pivot__sticky/ : /^(?!.*tm-pivot__sticky)/);
    });
  }
});

/** The window of a page whose long tasks a scroll records. */
interface LongTaskProbe {
  /** When the scroll began, on the page's clock (ms). */
  tmScrollStart: number;
  /** Each long task observed: its start on the page's clock and its duration (ms). */
  tmLongTasks: { start: number; duration: number }[];
  /** The observer that records them, buffered. */
  tmLongTaskObserver: PerformanceObserver;
}

test.describe('the large cube', () => {
  test('a 500,000-cell cube asks only for the cells it renders', async ({ page }) => {
    await open(page, 'pivot-large');
    const grid = page.getByTestId('pivot-large');
    await expect(grid.getByRole('treegrid')).toHaveAttribute('aria-rowcount', '1001');
    await expect(grid.getByRole('treegrid')).toHaveAttribute('aria-colcount', '501');
    const rendered = () => grid.locator('td.tm-pivot__value').count();
    const calls = async () => Number(await page.getByTestId('pivot-text-calls').textContent());
    await expect.poll(calls).toBe(await rendered());
    const first = await calls();
    expect(first).toBeLessThan(2000);
    // A scroll asks for the cells it brings in, and no more.
    await grid.locator('.tm-pivot__scroller').evaluate((scroller) => {
      scroller.scrollTop = 400 * 30;
      scroller.scrollLeft = 200 * 112;
    });
    await appStable(page);
    await expect(grid.getByRole('rowheader', { name: 'Account 405', exact: true })).toBeVisible();
    await expect.poll(calls).toBeGreaterThan(first);
    expect(await calls()).toBeLessThanOrEqual(first + (await rendered()));
  });

  // The scroll's budget is the specs' own: no long task over 50 ms while it runs (spec 0004
  // §16, spec 0023 §12's tiles row). Each step is also timed, from a page evaluation before the
  // wheel to the second animation frame after it, and recorded with the harness's own floor for
  // the triage only: that time holds two protocol round trips and up to two frame intervals
  // besides the scroll's own work, so it bounds nothing. The long tasks seen are recorded too,
  // so a run that passes still says how close it came.
  //
  // A wheel step's frame is the pivot re-binding the row and cell elements of the rows and
  // columns it brings into view (it creates none), then the style, layout and paint of what they
  // show; the overscan follows in a task of its own.
  // A plain cell is neither positioned nor a scroll container, so those cells bring no layers of
  // their own to that work.
  //
  // The frame sits near the limit under load. Run ten times beside only its own repeats, it saw
  // no long task; run once in the nightly battery, beside the battery's other tests on four
  // projects, it saw one of 51 ms and passed on retry. The cells' cheaper layers took a local run
  // of twenty, two at a time, from three failures (long tasks up to 74 ms) to none, and a local
  // battery's from thirty long tasks up to 87 ms to nine up to 54 ms: fewer and shorter, but not
  // yet under the limit there. A long-task observer reports only tasks over 50 ms, so the passing
  // runs say nothing of how close they came; the step times it records are the margin's only
  // measure.
  test('@perf @nightly scrolling the large cube runs no long task over 50 ms', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      "Long-task timing ('longtask' entries) is Chromium's alone.",
    );
    await open(page, 'pivot-large');
    const scroller = page.getByTestId('pivot-large').locator('.tm-pivot__scroller');
    const box = (await scroller.boundingBox())!;
    /** Times one step: from a page evaluation before the input to the second frame after it. */
    const timed = async (input: () => Promise<void>): Promise<number> => {
      const started = await page.evaluate(() => performance.now());
      await input();
      const ended = await page.evaluate(
        () =>
          new Promise<number>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
          ),
      );
      return ended - started;
    };
    /** Records a sorted set of step times on the test, for the triage. */
    const record = (type: string, times: number[]): void => {
      times.sort((a, b) => a - b);
      test.info().annotations.push({
        type,
        description: times.length === 0 ? 'none' : times.map((time) => time.toFixed(1)).join(', '),
      });
    };

    // Section: record long tasks, buffered, from just before the first wheel. A buffered observer
    // also hands over the cube's load, so only the tasks that start from this mark count.
    await page.evaluate(() => {
      const probe = window as unknown as LongTaskProbe;
      probe.tmScrollStart = performance.now();
      probe.tmLongTasks = [];
      probe.tmLongTaskObserver = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          probe.tmLongTasks.push({ start: entry.startTime, duration: entry.duration });
        }
      });
      probe.tmLongTaskObserver.observe({ type: 'longtask', buffered: true });
    });

    // Section: wheel a screen at a time down, then sideways, timing each step to its next frame.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const steps: number[] = [];
    for (const [dx, dy] of [
      [0, box.height],
      [box.width, 0],
    ]) {
      for (let step = 0; step < 30; step++) {
        steps.push(await timed(() => page.mouse.wheel(dx, dy)));
      }
    }

    // Section: once the last step settles, the long tasks the scroll ran, the observer's pending
    // records included.
    await appStable(page);
    const longTasks = await page.evaluate(() => {
      const probe = window as unknown as LongTaskProbe;
      for (const entry of probe.tmLongTaskObserver.takeRecords()) {
        probe.tmLongTasks.push({ start: entry.startTime, duration: entry.duration });
      }
      probe.tmLongTaskObserver.disconnect();
      return probe.tmLongTasks.filter((task) => task.start >= probe.tmScrollStart);
    });
    record('scroll steps, for information (ms, sorted)', steps);
    record(
      'long tasks while scrolling (ms, sorted)',
      longTasks.map((task) => task.duration),
    );

    // Section: the harness's own floor on this machine, recorded and not asserted: the same timing
    // with no input, and with a wheel over a corner of the page the pivot does not scroll. It runs
    // after the scroll, so a wheel that scrolls the page moves nothing the scroll measured.
    const idle: number[] = [];
    const offScroller: number[] = [];
    await page.mouse.move(2, 2);
    for (let step = 0; step < 20; step++) {
      idle.push(await timed(async () => undefined));
      offScroller.push(await timed(() => page.mouse.wheel(0, 50)));
    }
    record('harness floor, no input (ms, sorted)', idle);
    record('harness floor, a wheel the pivot does not take (ms, sorted)', offScroller);

    // Section: the budget.
    expect(
      longTasks.filter((task) => task.duration > 50).map((task) => Math.round(task.duration)),
      'the long tasks over 50 ms while the cube scrolled, in ms',
    ).toEqual([]);
  });
});
