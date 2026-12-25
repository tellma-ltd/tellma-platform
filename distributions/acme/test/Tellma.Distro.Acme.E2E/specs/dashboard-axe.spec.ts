// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { type TmAxeViolation, signInAs, tmAxeViolations } from '@tellma/core-testing/e2e';

import { blockServiceWorker, expect, test } from '../support/acme';
import {
  DASHBOARD,
  type StoredDashboard,
  cancelEdit,
  dashboardAction,
  deleteDashboards,
  holdRuns,
  openEditor,
  saveSalesOverview,
  tilesSettled,
} from '../support/dashboards';
import { animationsFinished, holdUserWrites, releaseUserWrites } from '../support/entity';
import { clientHeader } from '../support/reports';

// The home and the dashboard pages under axe (spec 0035 §17, WCAG AA), in
// each project's direction: the home, its tiles drawn; "Sales overview",
// saved by the flow, while its runs are held and once they land; present
// mode; the editor's canvas; and its dialogs: the gallery, a tile's
// settings, the dashboard's settings and the share dialog. The light theme
// runs on PR, the dark one nightly. Every scan runs every rule, and a test
// reads the contrast of present mode's parameter summary, a muted text that
// once failed it, on its own.

/** Present mode's compact parameter bar's summary of the arguments. */
const PRESENT_SUMMARY = '.tm-report-parameter-bar__summary';

/**
 * Lets the page's finite animations run, the pointer resting where no
 * control is, and returns what axe finds.
 *
 * @param page - The page.
 * @returns The violations.
 */
async function violations(page: Page): Promise<readonly TmAxeViolation[]> {
  await page.mouse.move(0, 0);
  await animationsFinished(page);
  return tmAxeViolations(page);
}

/**
 * Scans the page and asserts that it violates no rule.
 *
 * @param page - The page.
 * @param state - What the page shows, for the assertion's message.
 */
async function scan(page: Page, state: string): Promise<void> {
  expect(await violations(page), `axe violations in ${state}`).toEqual([]);
}

/**
 * Scans an open dialog's page, then closes the dialog with Escape.
 *
 * @param page - The page, a dialog open.
 * @param state - The dialog, for the assertion's message.
 */
async function scanDialog(page: Page, state: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await scan(page, state);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(
    `the home and dashboard pages under axe, ${theme}`,
    { tag: theme === 'dark' ? '@nightly' : [] },
    () => {
      test.use({ colorScheme: theme });
      // Each page's chunks load on its first visit, which the worker's install would hold.
      blockServiceWorker();

      /** The dashboard a flow saved, deleted when it ends. */
      let saved: StoredDashboard | null = null;

      /** The `Tellma-Client` header the app sends. */
      let client = '';

      test.beforeEach(async ({ page, cast }) => {
        await signInAs(page, cast.admin);
        client = await clientHeader(page);
        // The pages' preference writes, such as the recents, are held: the administrator is shared.
        await holdUserWrites(page.context());
      });

      test.afterEach(async ({ page }) => {
        if (saved !== null) {
          await deleteDashboards(page, client, [saved.id]);
          saved = null;
        }
        await releaseUserWrites(page);
      });

      test('the home, its tiles drawn', async ({ page, text }) => {
        await page.goto('/1');
        // A first visit after the sign-in loads the home's chunks.
        await expect(page.getByRole('heading', { level: 1, name: text.home })).toBeVisible({
          timeout: 15_000,
        });
        await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
        await expect(page.locator('tm-dashboard-tile [aria-busy="true"]')).toHaveCount(0);
        await scan(page, 'the home');
      });

      test('a dashboard loading, in view and in present mode', async ({ page }) => {
        saved = await saveSalesOverview(page, client);
        const runs = await holdRuns(page.context());

        // --- Loading: the report tiles' runs held, their skeletons showing ---
        await page.goto(`/1/dashboards/${saved.id}?p.Year=2024`);
        await expect(page.locator(`${DASHBOARD.tile} .tm-report-host__skeleton`)).toHaveCount(2);
        await scan(page, 'the loading dashboard');

        // --- View: every tile drawn ---
        await runs.release();
        await tilesSettled(page);
        await scan(page, 'the dashboard in view mode');

        // --- Present mode ---
        await dashboardAction(page, 'dashboard.present').click();
        await expect(page).toHaveURL(/[?&]present=/);
        await tilesSettled(page);
        await scan(page, 'present mode');
        await page.keyboard.press('Escape');
        await expect(page).not.toHaveURL(/[?&]present=/);
      });

      test('the editor, the gallery, the tile and dashboard settings, and the share dialog', async ({
        page,
        lang,
      }) => {
        saved = await saveSalesOverview(page, client);
        await page.goto(`/1/dashboards/${saved.id}?p.Year=2024`);
        await tilesSettled(page);

        // --- The share dialog, from view mode ---
        await dashboardAction(page, 'dashboard.share').click();
        await expect(page.locator('tm-share-dialog [data-tm-people]')).toBeVisible();
        await scanDialog(page, 'the share dialog');

        // --- The editor's canvas ---
        await openEditor(page, lang, 3);
        await scan(page, 'the editor');

        // --- The gallery ---
        await dashboardAction(page, 'dashboard.add-widget').click();
        await expect(
          page.locator('tm-dashboard-gallery .tm-dashboard-gallery__entry').first(),
        ).toBeVisible();
        await scanDialog(page, 'the gallery');

        // --- A tile's settings: the pivot's, from its options menu ---
        await page.locator(`${DASHBOARD.cell} ${DASHBOARD.cellOptions}`).first().click();
        await page.getByRole('menuitem').first().click();
        await expect(page.locator('tm-widget-dialog')).toBeVisible();
        await scanDialog(page, "a tile's settings");

        // --- The dashboard's settings ---
        await dashboardAction(page, 'dashboard.settings').click();
        await expect(page.locator('tm-dashboard-settings')).toBeVisible();
        await scanDialog(page, "the dashboard's settings");
        await cancelEdit(page, lang);
      });

      test("present mode's parameter summary reads at AA contrast", async ({ page, lang }) => {
        saved = await saveSalesOverview(page, client);
        await page.goto(`/1/dashboards/${saved.id}?p.Year=2024&present=`);
        await tilesSettled(page);
        await expect(page.locator(PRESENT_SUMMARY)).toBeVisible();

        const found = (await violations(page)).filter(
          (violation) => violation.id === 'color-contrast',
        );
        expect(found, `contrast in ${lang}`).toEqual([]);
      });
    },
  );
}
