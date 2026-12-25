// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { BrowserContext, Locator, Page } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  clientHeader,
  deleteReports,
  freshTitle,
  pageAction,
  reportHost,
  reportSettled,
  saveReport,
} from '../support/reports';

// A chart in the page's direction (spec 0034 §7.5, §7.6): the plot never
// mirrors, inside a left-to-right figure, while its text follows the page.
// A pie's legend, set at its logical start, stands at the physical right
// in Arabic and lists its entries in the data's order; a column chart's
// value axis's ticks read in the language's digits, Arabic-Indic in
// Arabic. The canvas's strings are read as the engine draws them: an init
// script records each fillText call with the point the canvas's transform
// puts it at.

/** One string the engine drew on a canvas. */
interface Drawn {
  /** The string, its bidi controls dropped. */
  readonly text: string;
  /** Its anchor's x in the canvas's pixels. */
  readonly x: number;
  /** Its anchor's y in the canvas's pixels. */
  readonly y: number;
}

/** A window whose canvases record what they draw. */
interface DrawnWindow extends Window {
  /** The strings drawn so far. */
  __acmeDrawn?: Drawn[];
}

/** Any bidi control character. */
const BIDI = /[؜‎‏‪-‮⁦-⁩]/gu;

/**
 * Records every string a 2D canvas context of the context's pages draws.
 *
 * @param context - The context.
 */
async function recordDrawn(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const drawn: { text: string; x: number; y: number }[] = [];
    (window as DrawnWindow).__acmeDrawn = drawn;
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      this: CanvasRenderingContext2D,
      text: string,
      x: number,
      y: number,
      maxWidth?: number,
    ) {
      const point = this.getTransform().transformPoint({ x, y });
      drawn.push({ text, x: point.x, y: point.y });
      return maxWidth === undefined
        ? fillText.call(this, text, x, y)
        : fillText.call(this, text, x, y, maxWidth);
    };
  });
}

/**
 * The strings drawn since the last call, bidi controls dropped.
 *
 * @param page - The page.
 * @returns The strings.
 */
async function takeDrawn(page: Page): Promise<Drawn[]> {
  const drawn = await page.evaluate(() => (window as DrawnWindow).__acmeDrawn?.splice(0) ?? []);
  return drawn.map((item) => ({ ...item, text: item.text.replace(BIDI, '').trim() }));
}

test.describe('chart rtl', () => {
  // The report's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  let client = '';
  let saved: number[] = [];

  test.beforeEach(async ({ page, cast }) => {
    saved = [];
    await recordDrawn(page.context());
    await signInAs(page, cast.admin);
    client = await clientHeader(page);
  });

  test.afterEach(async ({ page }) => {
    await deleteReports(page, client, saved);
  });

  /**
   * Saves a chart of the invoice lines' sales by center, largest first, and
   * opens it, once its canvas has drawn.
   *
   * @param page - The page.
   * @param type - The chart's type.
   * @returns The chart's host.
   */
  async function openChart(page: Page, type: 'column' | 'pie'): Promise<Locator> {
    const id = await saveReport(page, client, {
      title: freshTitle(`Chart direction ${type}`),
      root: 'acme.SalesInvoiceLine',
      kind: 'Chart',
      document: {
        formatVersion: 2,
        chart: {
          type,
          dimensions: [{ expr: 'Center.Name1' }],
          measure: { expr: 'sum(Amount)' },
          orderBy: 'measure',
          order: 'desc',
          options: { legend: type === 'pie' ? 'start' : 'none' },
        },
      },
    });
    saved.push(id);
    await takeDrawn(page);
    await page.goto(`/1/reports/${id}`);
    await reportSettled(page);
    const chart = reportHost(page).locator('tm-chart');
    await expect(chart.locator('canvas').first()).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as DrawnWindow).__acmeDrawn?.length ?? 0))
      .toBeGreaterThan(0);
    return chart;
  }

  test('the plot stays left to right, and its ticks read in the language’s digits', async ({
    page,
    lang,
  }) => {
    const rtl = lang === 'ar';
    const chart = await openChart(page, 'column');

    // --- The plot's frame is left to right; the canvas takes the page's direction ---
    expect(
      await chart.evaluate((host) => ({
        figure: getComputedStyle(host.querySelector('figure')!).direction,
        canvas: getComputedStyle(host.querySelector('canvas')!).direction,
      })),
    ).toEqual({ figure: 'ltr', canvas: rtl ? 'rtl' : 'ltr' });

    // --- The value axis's ticks: the strings that start with a digit, in the language's digits ---
    const texts = (await takeDrawn(page)).map((item) => item.text);
    const ticks = texts.filter((text) => /^[0-9٠-٩]/u.test(text));
    expect(ticks.length, JSON.stringify(texts)).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(tick, 'a tick').not.toMatch(rtl ? /[0-9]/u : /[٠-٩]/u);
    }
  });

  test("the legend stands at the page's start, its entries in the data's order", async ({
    page,
    lang,
  }) => {
    const rtl = lang === 'ar';
    const chart = await openChart(page, 'pie');
    const drawn = await takeDrawn(page);
    const width = await chart
      .locator('canvas')
      .first()
      .evaluate((element) => (element as HTMLCanvasElement).width);

    // --- The categories, in the data's order, as the table view lists them ---
    await pageAction(page, 'report.toggle-table').click();
    const grid = chart.getByRole('grid');
    await expect(grid).toBeVisible();
    // Each data row's first cell, after its row number's header.
    const categories = (
      await grid
        .locator('[role="row"]:has([role="gridcell"])')
        .evaluateAll((rows) =>
          rows.map((row) => row.querySelector('[role="gridcell"]')?.textContent ?? ''),
        )
    ).map((text) => text.replace(BIDI, '').trim());
    expect(categories.length).toBeGreaterThan(1);

    // --- One legend entry per category, at the start side, top to bottom in order ---
    // An entry too long for the legend's share of the width is cut, ending in an ellipsis.
    const shows = (item: Drawn, category: string): boolean => {
      const cut = /(?:\.\.\.|…)$/u.exec(item.text);
      return cut === null
        ? item.text === category
        : category.startsWith(item.text.slice(0, cut.index));
    };
    const legend = categories.map((category) => drawn.find((item) => shows(item, category)));
    expect(
      legend.every((item) => item !== undefined),
      JSON.stringify({ categories, drawn }),
    ).toBe(true);
    for (const item of legend) {
      expect(
        rtl ? item!.x > width / 2 : item!.x < width / 2,
        `"${item!.text}" at the start side`,
      ).toBe(true);
    }
    const ys = legend.map((item) => item!.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
  });
});
