// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { existsSync, readdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test';

import { animationsSettled, appStable, fontsLoaded } from '../support/settle';
import { storyUrl, type StoryUrlOptions } from '../support/story-map';

// The report renderers' pixel baselines (spec 0034 §14, "Visual, axe and
// budgets"): tm-chart per type and tm-pivot's styles, in light, dark and
// RTL, with animations off, at a device pixel ratio of 1 and with the
// showcase's own pinned fonts loaded. The baselines are generated on CI's
// Linux runner, never on a developer's machine, by the nightly tier's
// "Visual baselines" dispatch, which uploads them for a commit. Until this
// file's baselines are first committed its comparisons are skipped, so a run
// with none never writes one in place nor fails for want of one; once any
// is committed, a missing one fails its comparison like a changed one. The
// baselines are the Linux runner's only (Playwright names them per platform),
// so on any other platform the comparisons are skipped too. The specs are
// tagged @visual, which the PR tier leaves out: they compare in the nightly
// tier.

/** The chart story's plots, one per type, by their test ids' suffixes. */
const CHART_TYPES = ['column', 'bar', 'line', 'area', 'pie', 'doughnut'] as const;

/** The looks each renderer is pinned in: the light and dark themes left to right, and the light theme right to left. */
const LOOKS = [
  { name: 'light', options: { theme: 'light', dir: 'ltr' } },
  { name: 'dark', options: { theme: 'dark', dir: 'ltr' } },
  { name: 'rtl', options: { theme: 'light', dir: 'rtl' } },
] as const satisfies readonly { name: string; options: StoryUrlOptions }[];

// One device pixel per CSS pixel and a fixed viewport, so a baseline is the same on every run.
test.use({ deviceScaleFactor: 1, viewport: { width: 1280, height: 900 } });

/**
 * Skips the comparison while this file has no baselines at all: the nightly
 * tier's dispatch writes them on CI, and until they are first committed a
 * run must neither write one nor fail for want of one. Once the file's
 * baseline folder holds any file, a missing baseline is not skipped: a
 * renamed or deleted one fails its comparison. It also skips the comparison
 * on any platform but Linux, whose baselines are never committed.
 *
 * @param testInfo - The test's info.
 * @param name - The screenshot's name.
 */
function needBaseline(testInfo: TestInfo, name: string): void {
  const updating =
    testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed';
  // The condition: the folder of this file's baselines is missing or holds no file yet.
  const folder = dirname(testInfo.snapshotPath(name, { kind: 'screenshot' }));
  const none = !existsSync(folder) || readdirSync(folder).length === 0;
  test.skip(
    !updating && none,
    `No baselines for this file yet: the nightly tier's "Visual baselines" dispatch generates them.`,
  );
  // The baselines are generated on CI's Linux runner only, and Playwright looks
  // for a platform's own (a "-win32" or "-darwin" name elsewhere), which is
  // never committed: rendering differs by platform, so a comparison off Linux
  // would fail for want of a baseline no change of the developer's caused.
  test.skip(
    !updating && process.platform !== 'linux',
    `The baselines are CI's Linux runner's: the comparison runs on Linux only.`,
  );
}

/**
 * Opens a story in a look and waits until it has settled: its fonts loaded,
 * the app stable and no animation running.
 *
 * @param page - The page.
 * @param id - The story's id.
 * @param options - The look.
 * @param ready - An element that shows once the story has drawn.
 */
async function openStory(
  page: Page,
  id: string,
  options: StoryUrlOptions,
  ready: (page: Page) => Locator,
): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(storyUrl(id, options));
  await expect(ready(page)).toBeVisible();
  await fontsLoaded(page);
  await appStable(page);
  await animationsSettled(page.locator('body'));
}

test.describe('@visual report renderers, pixel baselines', () => {
  for (const look of LOOKS) {
    // --- tm-chart: each type's plot, in the look ---
    for (const type of CHART_TYPES) {
      test(`tm-chart, ${type}, ${look.name}`, async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'chromium', 'The baselines are Chromium’s.');
        const name = `chart-${type}-${look.name}.png`;
        needBaseline(testInfo, name);
        await openStory(page, 'chart', look.options, (shown) =>
          shown.getByTestId(`chart-${type}`).locator('canvas').first(),
        );
        const chart = page.getByTestId(`chart-${type}`);
        await chart.scrollIntoViewIfNeeded();
        await expect(chart).toHaveScreenshot(name, { animations: 'disabled', caret: 'hide' });
      });
    }

    // --- tm-pivot: its styles, collapsed and with every row and column expanded ---
    for (const state of ['collapsed', 'expanded'] as const) {
      test(`tm-pivot, ${state}, ${look.name}`, async ({ page, browserName }, testInfo) => {
        test.skip(browserName !== 'chromium', 'The baselines are Chromium’s.');
        const name = `pivot-${state}-${look.name}.png`;
        needBaseline(testInfo, name);
        await openStory(page, 'pivot', look.options, (shown) =>
          shown.getByTestId('pivot').getByRole('treegrid'),
        );
        if (state === 'expanded') {
          await page.getByTestId('pivot-expand-all').click();
          await appStable(page);
        }
        await expect(page.getByTestId('pivot')).toHaveScreenshot(name, {
          animations: 'disabled',
          caret: 'hide',
        });
      });
    }
  }
});
