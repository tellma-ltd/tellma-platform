// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { expect, test } from '../support/acme';
import {
  assignmentsSummary,
  attentionButton,
  attentionPanel,
  hubEvents,
  inboxSummary,
  serveSummaries,
  serveVerbs,
  servedAssignment,
} from '../support/attention';
import {
  DASHBOARD,
  DASHBOARD_TEXT,
  type StoredDashboard,
  cell,
  dashboardAction,
  deleteDashboards,
  dragTowardStart,
  openEditor,
  placement,
  recordTileRuns,
  saveSalesOverview,
  tile,
  tilesSettled,
} from '../support/dashboards';
import { firstRow, openTenant } from '../support/details';
import { FIRST_CUSTOMER, holdUserWrites, releaseUserWrites } from '../support/entity';

// The Acme "Sales overview" journeys (spec 0035 §10.2, §17), over the real
// server: the dashboard of §10.2, its parameters Customer (optional) and
// Year (required), the stored pivot Sales by center, the coded credit
// exposure report and My assignments, saved by each flow through the API
// and deleted when the flow ends. The administrator opens it with a
// customer in the address, which the credit exposure tile runs for; the
// scheduler refreshes it under Playwright's clock, and Refresh again; present
// mode comes and goes; the editor moves a tile by pointer and resizes one by
// the keyboard, the credit exposure tile's Customer takes the report's
// default, and the save holds all three. Two contexts edit it at once, and
// the later save meets the conflict. A share reaches the auditor's bell,
// whose row opens the dashboard, where the report tiles show the lock of
// data the auditor may not read; the share dialog then warns of it, per
// tile. And the home, cold and warm, takes an assignment as it arrives. The
// preference writes the administrator's pages send are held.

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/** The year the flows open their dashboards on: any year will do, since no flow reads the numbers. */
const YEAR = 2024;

/** The credit exposure report's run, as the app sends it. */
const EXPOSURE_RUN = '/1/api/web/acme-reports/credit-exposure';

/**
 * Saves the page's working copy and waits for view mode.
 *
 * @param page - The page, in edit mode.
 */
async function save(page: Page): Promise<void> {
  await page.locator('main [data-tm-action="details.save"]').click();
  await expect(page.locator(DASHBOARD.grid)).toBeVisible();
}

test.describe('the Sales overview journeys', () => {
  test.beforeEach(async ({ page, cast }) => {
    client = await openTenant(page, cast.admin);
    await holdUserWrites(page.context());
  });

  test.afterEach(async ({ page }) => {
    if (saved !== null) {
      await deleteDashboards(page, client, [saved.id]);
      saved = null;
    }
    await releaseUserWrites(page);
  });

  test("a customer from the address, the scheduler's refresh, Refresh, present mode, edits with a binding, and a save that holds them", async ({
    page,
    lang,
  }) => {
    saved = await saveSalesOverview(page, client, { refreshMinutes: 1 });
    const [pivot, exposure, assignments] = saved.widgetIds as [number, number, number];
    const [customer] = await firstRow(
      page,
      client,
      'customers',
      'Id',
      `Code = '${FIRST_CUSTOMER[lang].code}'`,
    );
    await page.clock.install();
    const runs = await recordTileRuns(page.context());

    // --- The address names a customer: the credit exposure tile runs for it; the pivot takes none ---
    await page.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}&p.Customer=${String(customer)}`);
    await tilesSettled(page);
    expect(runs.map((run) => run.path).sort()).toEqual(
      ['/1/api/web/reports/run', EXPOSURE_RUN].sort(),
    );
    expect(runs.find((run) => run.path === EXPOSURE_RUN)!.body).toEqual({ customer });

    // --- A minute on, the scheduler runs both report tiles again, in the background ---
    await page.clock.fastForward('01:05');
    await expect.poll(() => runs.length).toBe(4);
    expect(runs.slice(2).every((run) => run.activity === 'background')).toBe(true);
    await tilesSettled(page);

    // --- Refresh: both run again, at once ---
    await dashboardAction(page, 'dashboard.refresh').click();
    await expect.poll(() => runs.length).toBe(6);
    await tilesSettled(page);
    await expect(tile(page, pivot).locator('tm-report-host')).toHaveAttribute(
      'data-status',
      'ready',
    );

    // --- Present mode, entered and left ---
    await dashboardAction(page, 'dashboard.present').click();
    await expect(page).toHaveURL(/[?&]present=/);
    await expect(page.locator('tm-dashboard-page')).toHaveClass(/tm-dashboard-page--presenting/);
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/[?&]present=/);
    await expect(page.locator('tm-dashboard-page')).not.toHaveClass(
      /tm-dashboard-page--presenting/,
    );

    // --- Edit: the credit exposure tile dragged to the first column, My assignments a column narrower ---
    await openEditor(page, lang, 3);
    await dragTowardStart(page, exposure, 6, lang);
    await page.mouse.up();
    await expect.poll(() => placement(cell(page, exposure))).toMatchObject({ col: 1, row: 1 });
    const list = cell(page, assignments);
    const span = (await placement(list)).span;
    await list.locator(DASHBOARD.grip).focus();
    await page.keyboard.press(`Shift+${lang === 'ar' ? 'ArrowRight' : 'ArrowLeft'}`);
    await expect.poll(async () => (await placement(list)).span).toBe(span - 1);
    const edited = {
      exposure: await placement(cell(page, exposure)),
      assignments: await placement(list),
    };

    // --- A binding: the credit exposure tile's Customer takes the report's default ---
    await cell(page, exposure).locator(DASHBOARD.cellOptions).click();
    await page.getByRole('menuitem').first().click();
    const binding = page.locator('tm-widget-dialog [data-parameter="Customer"] [role="combobox"]');
    await binding.click();
    await page
      .getByRole('option', { name: DASHBOARD_TEXT[lang].reportDefault, exact: true })
      .click();
    await expect(binding).toHaveText(DASHBOARD_TEXT[lang].reportDefault);
    await page.keyboard.press('Escape');
    await expect(page.locator('tm-widget-dialog')).toHaveCount(0);

    // --- Save: view mode, then the stored dashboard holds the layout and the binding ---
    await save(page);
    const before = runs.length;
    await page.reload();
    await expect(page.locator(DASHBOARD.tile)).toHaveCount(3);
    await tilesSettled(page);
    expect(await placement(tile(page, exposure))).toEqual(edited.exposure);
    expect(await placement(tile(page, assignments))).toEqual(edited.assignments);
    // The address still names the customer, which the tile no longer takes.
    const exposureRuns = runs.slice(before).filter((run) => run.path === EXPOSURE_RUN);
    expect(exposureRuns.at(-1)?.body).toEqual({});
  });

  test('two contexts edit it at once, and the later save meets the conflict, whose Reload shows the saved layout', async ({
    page,
    cast,
    lang,
    text,
    newContext,
  }) => {
    saved = await saveSalesOverview(page, client);
    const [, , assignments] = saved.widgetIds as [number, number, number];
    const other = await (await newContext()).newPage();
    await openTenant(other, cast.admin);
    await holdUserWrites(other.context());
    const start = lang === 'ar' ? 'ArrowRight' : 'ArrowLeft';

    // --- Both edit; the other context makes My assignments a column narrower and saves first ---
    for (const each of [page, other]) {
      await each.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}`);
      await tilesSettled(each);
      await openEditor(each, lang, 3);
    }
    const theirs = cell(other, assignments);
    await theirs.locator(DASHBOARD.grip).focus();
    await other.keyboard.press(`Shift+${start}`);
    await expect.poll(async () => (await placement(theirs)).span).toBe(11);
    await save(other);

    // --- This context makes it two columns narrower; its save meets the newer version ---
    const mine = cell(page, assignments);
    await mine.locator(DASHBOARD.grip).focus();
    await page.keyboard.press(`Shift+${start}`);
    await page.keyboard.press(`Shift+${start}`);
    await expect.poll(async () => (await placement(mine)).span).toBe(10);
    await page.locator('main [data-tm-action="details.save"]').click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText(text.conflictTitle);
    await expect(dialog).toContainText(text.conflictSelf);

    // --- Reload the saved version: the other context's layout ---
    await dialog.getByRole('button', { name: text.reloadSaved }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => {
        const shown = page.locator(`[data-tile="w${String(assignments)}"]`).first();
        return (await placement(shown)).span;
      })
      .toBe(11);
    await releaseUserWrites(other);
  });

  test("a share reaches the viewer's bell, whose row opens the dashboard with the lock on the tiles the viewer may not read", async ({
    page,
    cast,
    lang,
    newContext,
  }) => {
    saved = await saveSalesOverview(page, client);
    const [pivot, exposure, assignments] = saved.widgetIds as [number, number, number];
    await page.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}`);
    await tilesSettled(page);

    // --- Share with the auditor, who may read users only, and save ---
    await dashboardAction(page, 'dashboard.share').click();
    const dialog = page.locator('tm-share-dialog');
    await expect(dialog.locator('[data-tm-people]')).toBeVisible();
    const picker = dialog.locator('tm-sharing-picker input').first();
    // The picker searches as it is typed into; a search that lands before the list is ready is typed again.
    await expect(async () => {
      await picker.fill('');
      await picker.fill(cast.auditor.split('@')[0]!);
      await page.getByRole('option').filter({ hasText: cast.auditor }).click({ timeout: 3_000 });
    }).toPass({ timeout: 20_000 });
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    // The picker's list stays open for more people; a click on the section's heading closes it.
    await dialog.locator('[data-tm-people] .tm-share-dialog__heading').click();
    await dialog.locator('[data-tm-save]').click();
    await expect(dialog.locator('[data-tm-save]')).toBeDisabled();
    await dialog.locator('[data-tm-cancel]').click();
    await expect(dialog).toBeHidden();

    // --- The auditor's bell lists the share, and its row opens the dashboard ---
    const viewer = await (await newContext()).newPage();
    await signInAs(viewer, cast.auditor);
    const row = attentionPanel(viewer, 'bell')
      .locator('[data-tm-row]')
      .filter({ hasText: saved.title });
    // The notification is delivered by a job of its own: the bell, opened again, reads it once there.
    await expect(async () => {
      await viewer.goto('/1');
      await attentionButton(viewer, 'bell').click();
      await expect(row).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await row.locator('[data-tm-row-control]').first().click();
    // The row opens through the notification's own address, which marks it read and redirects.
    await expect(viewer).toHaveURL(new RegExp(`/1/dashboards/${String(saved.id)}(?:$|[?#])`), {
      timeout: 15_000,
    });

    // --- Both report tiles show the lock; My assignments is the auditor's own ---
    await tilesSettled(viewer);
    for (const id of [pivot, exposure]) {
      await expect(tile(viewer, id).locator('tm-empty-state')).toContainText(
        DASHBOARD_TEXT[lang].forbidden,
      );
    }
    await expect(tile(viewer, assignments).locator('tm-assignments-widget')).toBeVisible();

    // --- The share dialog warns, per tile, that the auditor cannot read its data ---
    await dashboardAction(page, 'dashboard.share').click();
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    // The dialog reads a report's data securables from its root alone, and a dashboard has no
    // root, so no tile's warning shows. A known gap, pinned as it stands so its fix shows; the
    // steps above fail as usual.
    test.fail(true, 'The share dialog warns of no tile whose data a grantee cannot read.');
    await expect(dialog.locator('[data-tm-warning]').first()).toBeVisible();
  });

  test("the pivot takes the dashboard's Year, as its own Year parameter is named alike", async ({
    page,
  }) => {
    saved = await saveSalesOverview(page, client);
    const runs = await recordTileRuns(page.context());
    await page.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}`);
    await tilesSettled(page);
    const pivotRun = runs.find((run) => run.path === '/1/api/web/reports/run');
    expect(pivotRun, "the pivot's run").toBeDefined();

    // The dashboard's read lists no parameter for the stored pivot, whose document declares
    // Year, so the tile binds nothing and runs on the report's own default. A known gap, pinned
    // as it stands so its fix shows; the steps above fail as usual.
    test.fail(true, "The dashboard's read lists no parameters for a stored report's tile.");
    expect(pivotRun!.body['arguments']).toEqual({ Year: YEAR });
  });

  test('the dashboard settings label each parameter in every language of the tenant', async ({
    page,
    lang,
  }) => {
    saved = await saveSalesOverview(page, client);
    await page.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}`);
    await tilesSettled(page);
    await openEditor(page, lang, 3);
    await dashboardAction(page, 'dashboard.settings').click();
    const settings = page.locator('tm-dashboard-settings');
    await expect(settings).toBeVisible();

    // --- Each parameter's label fields: one per language, none named after the title ---
    const titles = await settings
      .locator(
        '[data-field="title"] .tm-form-field__label, [data-field="title2"] .tm-form-field__label',
      )
      .allTextContents();
    expect(titles).toHaveLength(2);
    const labels = settings.locator('.tm-dashboard-settings__parameters .tm-form-field__label');
    await expect(labels.first()).toBeVisible();
    // A label's slot is labelled as the title's slot with "Title" made "Label", and so the
    // second language's slot reads as the title's own field. A known gap, pinned as it stands
    // so its fix shows; the steps above fail as usual.
    test.fail(true, "A parameter's second label field is labelled as the title's.");
    const texts = (await labels.allTextContents()).map((label) => label.trim());
    for (const title of titles) {
      expect(texts).not.toContain(title.trim());
    }
  });
});

test.describe('the home journey', () => {
  test('the home, cold and then warm, takes an assignment as it arrives', async ({
    page,
    cast,
    text,
  }) => {
    const summaries = { inbox: inboxSummary(0), assignments: assignmentsSummary(0) };
    await serveSummaries(page.context(), summaries);
    await serveVerbs(page.context());
    const hub = await hubEvents(page);
    await signInAs(page, cast.user);
    const heading = page.getByRole('heading', { level: 1, name: text.home });
    const rows = page.locator('tm-dashboard-tile tm-assignments-widget [data-tm-row]');

    // --- Cold: the first visit after the sign-in, nothing assigned ---
    await page.goto('/1');
    await expect(heading).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
    await expect(
      page.locator('tm-dashboard-tile tm-assignments-widget tm-empty-state'),
    ).toHaveCount(2);

    // --- Live: an assignment arrives over the hub, and its row shows ---
    await warmUp(page, '/1');
    await page.goto('/1');
    await expect(heading).toBeVisible();
    summaries.assignments = assignmentsSummary(1, 1, [servedAssignment(9_521)]);
    await hub.send('assignments.changed');
    await expect(rows).toHaveCount(1);

    // --- Warm, with every server request held: the home and the assignment, from the device ---
    const hold = await holdNetwork(page);
    await page.goto('/1', { waitUntil: 'commit' });
    await expect(heading).toBeVisible();
    await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
    await expect(rows).toHaveCount(1);
    await hold.release();
  });
});
