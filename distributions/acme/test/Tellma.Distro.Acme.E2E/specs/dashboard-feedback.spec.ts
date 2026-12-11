// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';

import { type AcmeLanguage, expect, test } from '../support/acme';
import {
  DASHBOARD,
  DASHBOARD_TEXT,
  type StoredDashboard,
  announcements,
  cancelEdit,
  cell,
  customerOption,
  dashboardAction,
  deleteDashboards,
  dragTowardStart,
  draftWrites,
  holdRuns,
  openEditor,
  placement,
  recordAnnouncements,
  recordDraftWrites,
  recordTileRuns,
  saveSalesOverview,
  tile,
  tilesSettled,
} from '../support/dashboards';
import { openTenant } from '../support/details';
import { FIRST_CUSTOMER, holdUserWrites, releaseUserWrites } from '../support/entity';
import { shownFrame, watchFrame } from '../support/shell';

// The dashboard's instant feedback (spec 0035 §11, §13, §18's UI rules):
// Refresh clears every report tile in the click's frame and says so, then
// says the dashboard was updated once the runs land; a parameter's commit
// dims the tile it feeds at once, before its run answers; a pointer drag
// writes the working copy once, at its drop, however far the tile
// travelled, counted by the drafts the page persists to the tab's storage,
// with the drafts' debounce run out on Playwright's clock while the tile is
// still held; a keyboard move applies at once; and no tile but the one
// moved runs an animation (a transition, a CSS animation or an
// `animate()`), whichever `prefers-reduced-motion` value the browser
// reports. The flows hold the tiles' runs, so what they read never waited
// on the server. A frame probe per input records the frame each change first
// showed in, which parallel workers on one machine cannot hold, so that flow
// runs in the nightly tier's performance gates. Each flow saves "Sales
// overview" of its own and deletes it when it ends; the preference writes
// the page sends (the parameters it remembers) are held, so the shared
// administrator's preferences never change.

/** The latest frame a change may first show in: the first painted after its input. */
const FEEDBACK_FRAME = 1;

/** The year the flows' dashboards open on: any year will do, since no flow reads the numbers. */
const YEAR = 2024;

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/**
 * How far the clock runs to let the drafts' debounce, 300 ms, write what it
 * holds, and the announcer's 100 ms delay pass.
 */
const DRAFT_SETTLE_MS = 1_000;

/**
 * A widget's first column in a written draft, found by the widget's id
 * wherever the draft nests its rows.
 *
 * @param draft - The draft, as written.
 * @param id - The widget's id.
 * @returns Its first column, from 0; `undefined` when the draft holds no such row.
 */
function draftedColumn(draft: string, id: number): number | undefined {
  const find = (node: unknown): number | undefined => {
    if (Array.isArray(node)) {
      return node.map(find).find((found) => found !== undefined);
    }
    if (node !== null && typeof node === 'object') {
      const row = node as Record<string, unknown>;
      if (row['id'] === id && typeof row['x'] === 'number') {
        return row['x'];
      }
      return Object.values(row)
        .map(find)
        .find((found) => found !== undefined);
    }
    return undefined;
  };
  return find(JSON.parse(draft));
}

/**
 * Opens the flow's dashboard on {@link YEAR} and waits for its tiles to settle.
 *
 * @param page - The page.
 * @param dashboard - The dashboard.
 */
async function openDashboard(page: Page, dashboard: StoredDashboard): Promise<void> {
  await page.goto(`/1/dashboards/${dashboard.id}?p.Year=${YEAR}`);
  await tilesSettled(page);
}

/**
 * The running finite animations of the canvas's cells other than one, as
 * the cells' widget keys: CSS transitions, CSS animations and those an
 * element's `animate()` started. An infinite animation, such as a
 * skeleton's shimmer, is no motion a move caused, so it is left out.
 *
 * @param page - The page, in edit mode.
 * @param moved - The key of the cell the flow moved, such as `w12`.
 * @returns The other cells' keys whose animations run.
 */
function otherAnimations(page: Page, moved: string): Promise<string[]> {
  return page.evaluate(
    ({ selector, moved }) =>
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === 'running' &&
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .flatMap((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          const owner = target instanceof Element ? target.closest(selector) : null;
          const key = owner?.getAttribute('data-tile') ?? null;
          return key !== null && key !== moved ? [key] : [];
        }),
    { selector: DASHBOARD.cell, moved },
  );
}

/**
 * The arrow keys toward a page's inline start and end, in a project's language.
 *
 * @param lang - The project's language.
 * @returns The keys.
 */
function arrows(lang: AcmeLanguage): { readonly start: string; readonly end: string } {
  return lang === 'ar'
    ? { start: 'ArrowRight', end: 'ArrowLeft' }
    : { start: 'ArrowLeft', end: 'ArrowRight' };
}

test.describe('dashboard feedback', () => {
  test.beforeEach(async ({ page, cast }) => {
    client = await openTenant(page, cast.admin);
    await holdUserWrites(page.context());
    saved = await saveSalesOverview(page, client);
  });

  test.afterEach(async ({ page }) => {
    if (saved !== null) {
      await deleteDashboards(page, client, [saved.id]);
      saved = null;
    }
    await releaseUserWrites(page);
  });

  test('Refresh clears the report tiles and says so, and a commit dims the tile it feeds, before any run answers', async ({
    page,
    lang,
  }) => {
    const [pivot, exposure] = saved!.widgetIds as [number, number, number];
    await openDashboard(page, saved!);
    await recordAnnouncements(page);
    const runs = await holdRuns(page.context());
    // Registered after the hold, so it runs first and sees every run as it is sent.
    const sent = await recordTileRuns(page.context());

    // --- Refresh: both report tiles drop their output for the skeleton, and it is announced ---
    await dashboardAction(page, 'dashboard.refresh').click();
    for (const id of [pivot, exposure]) {
      await expect(tile(page, id).locator('.tm-report-host__skeleton')).toBeVisible();
    }
    await expect.poll(() => runs.held()).toBe(2);
    await expect.poll(() => announcements(page)).toContain(DASHBOARD_TEXT[lang].refreshing);
    await runs.release();
    await tilesSettled(page);
    await expect.poll(() => announcements(page)).toContain(DASHBOARD_TEXT[lang].refreshed);

    // --- A commit of Customer: the credit exposure tile it feeds dims under its bar while its run is held ---
    runs.hold();
    await (await customerOption(page, FIRST_CUSTOMER[lang].name)).click();
    await expect(tile(page, exposure).locator('.tm-report-host__body--reloading')).toBeVisible();
    // The pivot takes no customer: it neither dims nor runs.
    await expect(tile(page, pivot).locator('.tm-report-host__body--reloading')).toHaveCount(0);
    await expect.poll(() => runs.held()).toBe(1);
    // Refresh's two runs and the commit's one, each at low priority and in the foreground.
    expect(sent.map((run) => [run.priority, run.activity])).toEqual([
      ['low', undefined],
      ['low', undefined],
      ['low', undefined],
    ]);
    await runs.release();
    await tilesSettled(page);
  });

  test('a pointer drag writes the working copy once, at its drop, and a keyboard move applies at once', async ({
    page,
    lang,
  }) => {
    const [, exposure, assignments] = saved!.widgetIds as [number, number, number];
    // The clock, so the drafts' debounce can be run out at once rather than waited for.
    await page.clock.install();
    await recordDraftWrites(page.context());
    await openDashboard(page, saved!);
    await openEditor(page, lang, 3);
    await recordAnnouncements(page);
    // Whatever the editor's opening wrote is persisted before the count starts.
    await page.clock.runFor(DRAFT_SETTLE_MS);
    const opened = (await draftWrites(page)).length;

    // --- A pointer drag six columns toward the start: the lifted tile follows, nothing is written ---
    const moved = cell(page, exposure);
    expect(await placement(moved)).toMatchObject({ col: 7, row: 1 });
    await dragTowardStart(page, exposure, 6, lang);
    await expect(moved).toHaveClass(/tm-dashboard-editor__cell--lifted/);
    await expect(page.locator('.tm-dashboard-editor__placeholder')).toBeVisible();
    // The drafts' debounce, run out with the tile still held: a write made during the travel is persisted now.
    await page.clock.runFor(DRAFT_SETTLE_MS);
    expect(
      (await draftWrites(page)).slice(opened),
      'nothing is written while the tile travels',
    ).toEqual([]);
    expect(await announcements(page), 'nothing is announced while the tile travels').toEqual([]);

    // --- The drop: one write, at the first column, and its one announcement ---
    await page.mouse.up();
    await expect(moved).not.toHaveClass(/tm-dashboard-editor__cell--lifted/);
    await expect.poll(() => placement(moved)).toMatchObject({ col: 1, row: 1 });
    await page.clock.runFor(DRAFT_SETTLE_MS);
    const written = (await draftWrites(page)).slice(opened);
    expect(written, 'one write for the drop').toHaveLength(1);
    expect(draftedColumn(written[0]!.value, exposure), "the written tile's column").toBe(0);
    await expect.poll(() => announcements(page)).toHaveLength(1);

    // --- The keyboard: My assignments a column narrower, then a column toward the end, each at once and announced ---
    const list = cell(page, assignments);
    const before = await placement(list);
    await list.locator(DASHBOARD.grip).focus();
    await page.keyboard.press(`Shift+${arrows(lang).start}`);
    await expect.poll(() => placement(list)).toMatchObject({ col: 1, span: before.span - 1 });
    // The announcer reads the latest message alone: the next key waits for this one.
    await expect.poll(() => announcements(page)).toHaveLength(2);
    await page.keyboard.press(arrows(lang).end);
    await expect.poll(() => placement(list)).toMatchObject({ col: 2, span: before.span - 1 });
    await expect.poll(() => announcements(page)).toHaveLength(3);

    await cancelEdit(page, lang);
  });

  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    test(`no other tile runs an animation as one is dragged and moved, with prefers-reduced-motion: ${reducedMotion}`, async ({
      page,
      lang,
    }) => {
      const [pivot, exposure, assignments] = saved!.widgetIds as [number, number, number];
      await page.emulateMedia({ reducedMotion });
      await openDashboard(page, saved!);
      await openEditor(page, lang, 3);

      // --- A drag whose preview pushes the pivot aside: no other cell animates as it moves ---
      await dragTowardStart(page, exposure, 6, lang);
      await expect(page.locator('.tm-dashboard-editor__placeholder')).toBeVisible();
      await expect.poll(() => placement(cell(page, pivot))).not.toMatchObject({ col: 1, row: 1 });
      expect(await otherAnimations(page, `w${exposure}`)).toEqual([]);
      await page.mouse.up();
      expect(await otherAnimations(page, `w${exposure}`)).toEqual([]);

      // --- The keyboard: My assignments narrower, then moved; none either ---
      const list = cell(page, assignments);
      await list.locator(DASHBOARD.grip).focus();
      await page.keyboard.press(`Shift+${arrows(lang).start}`);
      await page.keyboard.press(arrows(lang).end);
      await expect.poll(() => placement(list)).toMatchObject({ col: 2 });
      expect(await otherAnimations(page, `w${assignments}`)).toEqual([]);

      await cancelEdit(page, lang);
    });
  }

  test('Refresh, a commit and a keyboard move each show in the frame after their input @perf', async ({
    page,
    lang,
  }) => {
    const frames: Record<string, number> = {};
    const [pivot, exposure, assignments] = saved!.widgetIds as [number, number, number];
    await openDashboard(page, saved!);
    const runs = await holdRuns(page.context());

    // --- Refresh: both report tiles' skeletons ---
    await watchFrame(page, 'click', [
      `[data-tile="w${pivot}"] .tm-report-host__skeleton`,
      `[data-tile="w${exposure}"] .tm-report-host__skeleton`,
    ]);
    await dashboardAction(page, 'dashboard.refresh').click();
    frames['refresh'] = await shownFrame(page, "the report tiles' skeletons after Refresh");
    await runs.release();
    await tilesSettled(page);

    // --- A commit of Customer: the credit exposure tile dims ---
    runs.hold();
    const option = await customerOption(page, FIRST_CUSTOMER[lang].name);
    await watchFrame(page, 'click', `[data-tile="w${exposure}"] .tm-report-host__body--reloading`);
    await option.click();
    frames['commit'] = await shownFrame(page, 'the credit exposure tile dimmed after the commit');
    await runs.release();
    await tilesSettled(page);

    // --- The keyboard: My assignments' cell, a column narrower, then a column toward the end ---
    await openEditor(page, lang, 3);
    const list = cell(page, assignments);
    await list.locator(DASHBOARD.grip).focus();
    await page.keyboard.press(`Shift+${arrows(lang).start}`);
    await expect.poll(() => placement(list)).toMatchObject({ col: 1 });
    await watchFrame(
      page,
      'keydown',
      `${DASHBOARD.cell}[data-tile="w${assignments}"][style*="--tm-col: 2;"]`,
      {
        key: arrows(lang).end,
      },
    );
    await page.keyboard.press(arrows(lang).end);
    frames['keyboard move'] = await shownFrame(
      page,
      "My assignments' cell a column toward the end",
    );
    await cancelEdit(page, lang);

    test.info().annotations.push({ type: 'feedback frames', description: JSON.stringify(frames) });
    for (const [what, frame] of Object.entries(frames)) {
      expect(frame, what).toBeLessThanOrEqual(FEEDBACK_FRAME);
    }
  });
});
