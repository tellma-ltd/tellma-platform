// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page, Route } from '@playwright/test';
import { signInAs } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, blockServiceWorker, expect, holdChunks, test } from '../support/acme';
import { holdUserWrites, releaseUserWrites } from '../support/entity';
import {
  EMPTY_YEAR,
  SALES_BY_CENTER,
  clientHeader,
  pageAction,
  pivotGrid,
  reportHost,
  reportId,
  reportSettled,
  switchLanguage,
} from '../support/reports';
import { type Box, boxes, restoreLanguage, storedLanguage } from '../support/shell';

// Stable layout (spec 0034 §3.3, §15's UI rules): the report page's header,
// its parameter band and its output box keep their place and size across the
// first load (its skeleton, then the drawn output), a reload (the held output
// dimmed under the bar, then the new one), a failed run, a run with no data
// and a language switch. The band's height depends only on the parameters and the width,
// and every state draws inside the output box. In the other language the
// header's and the band's edges mirror, so their block offsets and heights
// are compared there, and the output box whole. Where the host draws its own
// bar, the room it holds while the bar's code loads is the bar's height, the
// compact bar's below sm, so the output stays when the bar lands.

/** The parts measured: the title row's heading, the band's bar and the output box. */
const PARTS = {
  header: 'main h1',
  band: 'main tm-report-parameter-bar',
  output: 'main tm-report-host .tm-report-host__output',
} as const;

/** The reports' run route. */
const RUN = '**/1/api/web/reports/run';

/** The parts' boxes, by part. */
type Measured = Readonly<Record<keyof typeof PARTS, Box>>;

/**
 * Measures the parts, each the first match of its selector.
 *
 * @param page - The page.
 * @returns The boxes.
 */
async function measure(page: Page): Promise<Measured> {
  const measured: Partial<Record<keyof typeof PARTS, Box>> = {};
  for (const [part, selector] of Object.entries(PARTS) as [keyof typeof PARTS, string][]) {
    const found = Object.values(await boxes(page, selector));
    expect(found.length, `${part} is on the page`).toBeGreaterThan(0);
    measured[part] = found[0]!;
  }
  return measured as Measured;
}

/**
 * What a language switch keeps: the header's and the band's block offsets
 * and heights, and the output box's, with its width and its inline start
 * measured from the side the language starts at.
 *
 * @param measured - The boxes.
 * @param rtl - Whether the language reads right to left.
 * @param viewport - The viewport's width.
 * @returns What a language switch keeps.
 */
function blockOf(measured: Measured, rtl: boolean, viewport: number): object {
  const { output } = measured;
  return {
    header: { y: measured.header.y, height: measured.header.height },
    band: { y: measured.band.y, height: measured.band.height },
    output: { ...output, x: rtl ? viewport - output.x - output.width : output.x },
  };
}

/**
 * Opens the seeded pivot's page and measures it once it has drawn.
 *
 * @param page - The page, signed in.
 * @returns The boxes.
 */
async function openPivot(page: Page): Promise<Measured> {
  const client = await clientHeader(page);
  const id = await reportId(page, client, SALES_BY_CENTER);
  await page.goto(`/1/reports/${id}`);
  await reportSettled(page);
  await expect(pivotGrid(page)).toBeVisible();
  return measure(page);
}

/**
 * Ends a flow: releases its held user writes and closes its page, then puts
 * the shared administrator's stored language back and reads it back, so a
 * locale write that got past the held routes as the page left cannot
 * outlive the flow. The language goes back however the release ends.
 *
 * @param page - The flow's page.
 * @param language - The stored language as the flow found it.
 */
async function endFlow(page: Page, language: string | null): Promise<void> {
  try {
    await releaseUserWrites(page);
  } finally {
    await restoreLanguage(page.context(), language);
  }
}

test.describe('report geometry', () => {
  // Each page's chunks load on its first visit, which the worker's install would hold.
  blockServiceWorker();

  /** The user writes the flow's pages sent, held unanswered. */
  let held: readonly Route[] = [];
  /** The shared administrator's stored language as the flow found it. */
  let language: string | null = null;

  test.beforeEach(async ({ page, cast }) => {
    await signInAs(page, cast.admin);
    language = await storedLanguage(page.context());
    held = await holdUserWrites(page.context());
  });

  test.afterEach(async ({ page }) => {
    // A flow that ended itself has done both already.
    if (!page.isClosed()) {
      await endFlow(page, language);
    }
  });

  test('the header, the band and the output keep their boxes across a reload, an error and no data', async ({
    page,
  }) => {
    // --- The first load, settled ---
    const loaded = await openPivot(page);

    // --- A reload, its run held: the held output dims under the reloading bar, in the same boxes ---
    const held: Route[] = [];
    // The context's route, which sees the runs of every tab of the context.
    await page.context().route(RUN, (route) => void held.push(route));
    await pageAction(page, 'report.refresh').click();
    await expect(reportHost(page).locator('.tm-report-host__body--reloading')).toBeVisible();
    await expect.poll(() => held.length).toBe(1);
    expect(await measure(page), 'while reloading').toEqual(loaded);
    // Released before the route goes: an unroute settles the requests it still holds.
    await Promise.all(held.map((route) => route.continue()));
    await page.context().unroute(RUN);
    await reportSettled(page);
    expect(await measure(page), 'after a refresh').toEqual(loaded);

    // --- A failed run: the error state draws inside the output box ---
    await page.context().route(RUN, (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/problem+json',
        body: '{"code":"server"}',
      }),
    );
    await pageAction(page, 'report.refresh').click();
    await expect(reportHost(page)).toHaveAttribute('data-status', 'error');
    await reportSettled(page);
    expect(await measure(page), 'after an error').toEqual(loaded);
    await page.context().unroute(RUN);

    // --- No data: a year without sales ---
    const field = page.locator('main tm-report-parameter-field input').first();
    await field.fill(String(EMPTY_YEAR));
    await field.press('Enter');
    await expect(reportHost(page).locator('tm-empty-state[data-state="no-data"]')).toBeVisible();
    expect(await measure(page), 'with no data').toEqual(loaded);
  });

  // The band's fields hold their place at their control's size while the controls' code loads, so
  // the skeleton's band is the settled band whichever lands first.
  test('the first load draws its skeleton in the boxes the output then keeps', async ({ page }) => {
    // --- The first load, its run held: the skeleton shows ---
    const client = await clientHeader(page);
    const id = await reportId(page, client, SALES_BY_CENTER);
    const held: Route[] = [];
    await page.context().route(RUN, (route) => void held.push(route));
    await page.goto(`/1/reports/${id}`);
    await expect(reportHost(page).locator('.tm-report-host__skeleton')).toBeVisible({
      timeout: 15_000,
    });
    await expect.poll(() => held.length).toBe(1);
    // The record has landed: the title shows, so what differs is the state, not the page's own read.
    await expect(page.locator('main h1')).not.toHaveText('');
    const skeleton = await measure(page);

    // --- The run answers: the pivot draws ---
    await Promise.all(held.map((route) => route.continue()));
    await page.context().unroute(RUN);
    await reportSettled(page);
    await expect(pivotGrid(page)).toBeVisible();
    const loaded = await measure(page);

    expect(skeleton, 'the skeleton against the drawn output').toEqual(loaded);
  });

  test('a language switch keeps the boxes, their edges mirrored', async ({ page, lang }) => {
    const width = page.viewportSize()!.width;
    const loaded = await openPivot(page);
    const other: AcmeLanguage = lang === 'en' ? 'ar' : 'en';
    await switchLanguage(page, lang, other);
    // The switch's locale write leaves 600 ms after it and is held before the flow ends, so the
    // flow's end meets the write in flight: the release leaves the page before it fails the write,
    // or the app would take the failure for an offline server and send the write again as it goes.
    await expect
      .poll(() =>
        held.some((route) => new URL(route.request().url()).pathname.endsWith('/users/me/locale')),
      )
      .toBe(true);
    await reportSettled(page);
    const switched = blockOf(await measure(page), other === 'ar', width);
    // The flow ends before the comparison, so a failure to restore the stored language fails the
    // test whatever the boxes.
    await endFlow(page, language);

    // The title's and the labels' lines keep their heights whatever the language's leading, so
    // the title row, the band and the output box keep theirs too.
    expect(switched, 'in the other language').toEqual(blockOf(loaded, lang === 'ar', width));
  });

  // The studio's problems badge leads the title row's end slot at every width (spec 0034 §12.2),
  // beside the page's actions. At a small phone's width a new report's row 1 already gives its
  // end slot a line of its own (Save, Cancel and More beside the crumb, the title and the kept
  // place of Unsaved changes do not fit one line), so the badge must neither push the slot onto
  // a line it would not take without it nor wrap the slot itself: the slot's items stay on one
  // line, inside the row. A new report's empty definition has problems, so its badge shows once
  // the checks land.
  test('the studio’s problems badge never takes row 1 onto another line at a small phone’s width (360)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/1/reports/new?root=acme.Customer');
    const badge = page.locator('main .tm-page-header__title-row .tm-studio-checks__badge');
    // The studio's chunks load on the first visit: on a busy machine, a while.
    await expect(badge).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);
    const row = await page.evaluate(() => {
      const title = document.querySelector('main .tm-page-header__title-row')!;
      const box = title.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(title).columnGap) || 0;
      const end = title.querySelector(':scope > .tm-page-header__end')!;
      const shown = (items: Element[]): DOMRect[] =>
        items.map((item) => item.getBoundingClientRect()).filter((item) => item.width > 0);
      // The title's line: the crumb, the title and the extras.
      const leading = shown([...title.children].filter((item) => item !== end));
      // The slot's drawn items: the badge, then the action bar's buttons.
      const items = shown([...end.querySelectorAll('button')]);
      const centre = (item: DOMRect): number => Math.round(item.top + item.height / 2);
      const badgeBox = end.querySelector('.tm-studio-checks__badge')!.getBoundingClientRect();
      const leadingWidth = leading.reduce((sum, item) => sum + item.width + gap, 0);
      const endWidth = end.getBoundingClientRect().width;
      return {
        // The slot's items share one line.
        slotLines: new Set(items.map(centre)).size,
        outside: [...leading, ...items].filter(
          (item) => item.left < box.left - 0.5 || item.right > box.right + 0.5,
        ).length,
        // The slot leaves the title's line only where it would without the badge too.
        ownLineWithoutBadge:
          centre(end.getBoundingClientRect()) === centre(leading[0]!) ||
          leadingWidth + endWidth - badgeBox.width - gap > box.width,
      };
    });
    expect(row, 'row 1 with the badge').toEqual({
      slotLines: 1,
      outside: 0,
      ownLineWithoutBadge: true,
    });
  });

  test.describe('the host’s own bar', () => {
    // The worker would answer the bar's file from its cache, past the page's route: the hold needs
    // it blocked.
    test.use({ serviceWorkers: 'block' });

    test.afterEach(async ({ page }) => {
      if (!page.isClosed()) {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
    });

    // Where the page does not draw the bar in its header, as in the studio's preview, the host
    // draws its own once the bar's code lands, holding its room meanwhile: from sm a line of
    // fields, and below it the compact bar, whose room is shorter. Below md the studio shows the
    // definition or the preview, one at a time, and the preview is a toggle away.
    for (const width of [1280, 390] as const) {
      test(`the output keeps its box when the bar’s code lands (${width})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const client = await clientHeader(page);
        const id = await reportId(page, client, SALES_BY_CENTER);

        // --- The studio's preview, the bar's code held: its room shows, and the run settles ---
        const bar = await holdChunks(page, 'tm-report-parameter-bar__fields');
        await page.goto(`/1/reports/${id}/studio`);
        if (width < 768) {
          // The toggle once the report's definition has loaded into the studio, which shows it first.
          await expect(
            page.locator('tm-studio-definition [data-section="general"] input').first(),
          ).not.toHaveValue('', { timeout: 15_000 });
          const toPreview = page
            .locator('tm-report-studio .tm-report-studio__top tm-segmented')
            .getByRole('radio')
            .nth(1);
          await toPreview.check();
          await expect(toPreview).toBeChecked();
        }
        const preview = page.locator('tm-studio-preview');
        const room = preview.locator('.tm-report-host__parameters');
        await expect(room).toBeVisible({ timeout: 15_000 });
        const host = preview.locator('tm-report-host');
        await expect(host).toHaveAttribute('data-status', /^(?:ready|waiting|error)$/, {
          timeout: 15_000,
        });
        const output = preview.locator('.tm-report-host__output');
        const before = { room: (await room.boundingBox())!, output: (await output.boundingBox())! };

        // --- The code lands: the bar takes the room's place, in its form for the width, and the output stays ---
        await bar.release();
        const form = width < 576 ? '__compact' : '__fields';
        await expect(
          preview.locator(`tm-report-parameter-bar .tm-report-parameter-bar${form}`),
        ).toBeVisible();
        await expect(room).toHaveCount(0);
        const drawn = (await preview.locator('tm-report-parameter-bar').boundingBox())!;
        expect(drawn.height, 'the bar against its room').toBeCloseTo(before.room.height, 1);
        expect(await output.boundingBox(), 'the output').toEqual(before.output);
      });
    }
  });
});
