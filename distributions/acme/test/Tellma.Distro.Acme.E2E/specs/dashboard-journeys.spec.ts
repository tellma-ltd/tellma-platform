// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Page } from '@playwright/test';
import { holdNetwork, signInAs, warmUp } from '@tellma/core-testing/e2e';

import { type AcmeLanguage, expect, test } from '../support/acme';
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
  CREDIT_EXPOSURE_KEY,
  cell,
  dashboardAction,
  deleteDashboards,
  dragTowardStart,
  openEditor,
  placement,
  readDashboard,
  recordTileRuns,
  saveSalesOverview,
  tile,
  tilesSettled,
} from '../support/dashboards';
import { firstRow, openTenant } from '../support/details';
import { FIRST_CUSTOMER, holdUserWrites, releaseUserWrites } from '../support/entity';
import { REPORT_TEXT, SALES_BY_CENTER, freshTitle, reportId } from '../support/reports';

// The Acme "Sales overview" journeys (spec 0035 §10.2, §17), over the real
// server: the dashboard of §10.2, its parameters Customer (optional) and
// Year (required), the stored pivot Sales by center, the coded credit
// exposure report and My assignments. One flow makes it in the editor: its
// title and parameters in Dashboard settings, the two reports from the
// gallery, the credit exposure tile's Customer named in its widget dialog,
// and a save the server then holds as made. The other flows save it through
// the API; each deletes its own when it ends. The administrator opens it with a
// customer in the address, which the credit exposure tile runs for; the
// scheduler refreshes it under Playwright's clock, and Refresh again; present
// mode comes and goes; the editor moves a tile by pointer and resizes one by
// the keyboard, the credit exposure tile's Customer takes the report's
// default, and the save holds all three. Two contexts edit it at once, and
// the later save meets the conflict. A share reaches the auditor's bell,
// whose row opens the dashboard, where the report tiles show the lock of
// data the auditor may not read; the share dialog then warns of it, per
// tile. The auditor's context is warmed before the bell, so its routes'
// code is cached as a returning user's is. And the home, cold and warm, takes an assignment as it arrives. The
// preference writes the administrator's pages send are held.

/** The dashboard a flow saved, deleted when it ends. */
let saved: StoredDashboard | null = null;

/** The `Tellma-Client` header the app sends. */
let client = '';

/** The year the flows open their dashboards on: any year will do, since no flow reads the numbers. */
const YEAR = 2024;

/** A dashboard parameter's label fields in each project's language, for the tenant's English and Arabic. */
const PARAMETER_LABELS: Readonly<Record<AcmeLanguage, readonly string[]>> = {
  en: ['Label (E)', 'Label (ع)'],
  ar: ['التسمية (E)', 'التسمية (ع)'],
};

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

/**
 * Closes the widget dialog with Done, which keeps its edits.
 *
 * @param page - The page, its widget dialog open.
 * @param lang - The project's language.
 */
async function closeWidgetDialog(page: Page, lang: AcmeLanguage): Promise<void> {
  const dialog = page.getByRole('dialog').filter({ has: page.locator('tm-widget-dialog') });
  await dialog.getByRole('button', { name: DASHBOARD_TEXT[lang].done, exact: true }).click();
  await expect(page.locator('tm-widget-dialog')).toHaveCount(0);
}

/** A parameter the creation flow declares in Dashboard settings. */
interface Declared {
  /** Its key. */
  readonly key: string;
  /** Its entity's option, when it names one. */
  readonly entity?: string | RegExp;
  /** Whether it is required. */
  readonly required: boolean;
}

/**
 * Declares a number parameter in the open Dashboard settings: Add
 * parameter, its key, its label in the first language (the key again), its
 * type, its entity and whether it is required. Each field is found by its
 * place in the parameter's rows, not by its label.
 *
 * @param page - The page, its Dashboard settings open.
 * @param lang - The project's language.
 * @param parameter - The parameter.
 */
async function declare(page: Page, lang: AcmeLanguage, parameter: Declared): Promise<void> {
  const settings = page.locator('tm-dashboard-settings');
  const items = settings.locator('.tm-dashboard-settings__item');
  const count = await items.count();
  await settings.locator('.tm-dashboard-settings__add').click();
  await expect(items).toHaveCount(count + 1);
  const item = items.last();
  // The first row: the key, then a label per language.
  const names = item.locator('.tm-dashboard-settings__row').first().locator('input');
  await names.nth(0).fill(parameter.key);
  await names.nth(1).fill(parameter.key);
  await names.nth(1).blur();
  await expect(item).toHaveAttribute('data-parameter', parameter.key);
  // The second row: the type, then, for a number, its entity; then Required.
  await item.locator('[data-member="type"] [role="combobox"]').click();
  await page.getByRole('option', { name: DASHBOARD_TEXT[lang].number, exact: true }).click();
  const second = item.locator('.tm-dashboard-settings__row').nth(1);
  const selects = second.locator('[role="combobox"]');
  await expect(selects).toHaveCount(2);
  if (parameter.entity !== undefined) {
    await selects.nth(1).click();
    await page.getByRole('option', { name: parameter.entity, exact: true }).click();
  }
  if (parameter.required) {
    await second.getByRole('checkbox').check();
  }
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
    expect(runs.slice(4).map((run) => [run.priority, run.activity])).toEqual([
      ['low', undefined],
      ['low', undefined],
    ]);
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
    // Escape puts the binding back: opened again, the dialog shows it as it was, and Done keeps the pick.
    await page.keyboard.press('Escape');
    await expect(page.locator('tm-widget-dialog')).toHaveCount(0);
    await cell(page, exposure).locator(DASHBOARD.cellOptions).click();
    await page.getByRole('menuitem').first().click();
    await expect(binding).toBeVisible();
    await expect(binding).not.toHaveText(DASHBOARD_TEXT[lang].reportDefault);
    await binding.click();
    await page
      .getByRole('option', { name: DASHBOARD_TEXT[lang].reportDefault, exact: true })
      .click();
    await expect(binding).toHaveText(DASHBOARD_TEXT[lang].reportDefault);
    await closeWidgetDialog(page, lang);

    // --- Save: view mode, then the stored dashboard holds the layout and the binding ---
    await save(page);
    await expect(page).toHaveURL(new RegExp(`[?&]p[.]Customer=${String(customer)}(?:$|&)`));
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

  test('Sales overview made in the editor: its parameters in Dashboard settings, its widgets from the gallery, a binding, and a save', async ({
    page,
    lang,
    text,
  }) => {
    const title = freshTitle('Sales overview');
    const reports = REPORT_TEXT[lang];

    // --- A new dashboard, its title and its parameters in Dashboard settings ---
    await page.goto('/1/dashboards/new');
    await dashboardAction(page, 'dashboard.settings').click();
    const settings = page.locator('tm-dashboard-settings');
    await expect(settings).toBeVisible();
    await settings.locator('[data-field="title1"] input').fill(title);
    await declare(page, lang, { key: 'Customer', entity: text.customers, required: false });
    await declare(page, lang, { key: 'Year', required: true });
    await settings.getByRole('button', { name: DASHBOARD_TEXT[lang].done, exact: true }).click();
    await expect(settings).toHaveCount(0);

    // --- The gallery: the coded credit exposure report, the stored Sales by center, then My assignments ---
    const gallery = page.locator('tm-dashboard-gallery');
    await dashboardAction(page, 'dashboard.add-widget').click();
    await gallery
      .locator('[data-group="built-in"] .tm-dashboard-gallery__entry')
      .filter({ hasText: reports.creditExposure })
      .click();
    await expect(gallery).toHaveCount(0);
    await dashboardAction(page, 'dashboard.add-widget').click();
    await gallery.locator('.tm-dashboard-gallery__search').fill(reports.salesByCenter);
    await gallery
      .locator('[data-group="saved"] .tm-dashboard-gallery__entry')
      .filter({ hasText: reports.salesByCenter })
      .first()
      .click();
    await expect(gallery).toHaveCount(0);
    // Each report's required parameter is fed, Year by its key, so no widget dialog opens.
    await expect(page.locator('tm-widget-dialog')).toHaveCount(0);
    await dashboardAction(page, 'dashboard.add-widget').click();
    await gallery.locator('.tm-dashboard-gallery__kinds').getByRole('radio').nth(1).check();
    await gallery
      .locator('[data-group="other"] .tm-dashboard-gallery__entry')
      .filter({ hasText: text.toMe })
      .click();
    await expect(gallery).toHaveCount(0);
    const cells = page.locator(DASHBOARD.cell);
    await expect(cells).toHaveCount(3);

    // --- A binding: the credit exposure tile's Customer named in its widget dialog ---
    await cells.filter({ hasText: reports.creditExposure }).locator(DASHBOARD.cellOptions).click();
    await page.getByRole('menuitem').first().click();
    const binding = page.locator('tm-widget-dialog [data-parameter="Customer"] [role="combobox"]');
    await binding.first().click();
    await page
      .getByRole('option', { name: DASHBOARD_TEXT[lang].dashboardParameter, exact: true })
      .click();
    // The source takes the first declared parameter, Customer; the flow names Year, then
    // Customer again, so the stored binding is the second select's own last write.
    await expect(binding).toHaveCount(2);
    await expect(binding.nth(1)).toHaveText('Customer');
    // A last pick re-picks Customer, the value the select holds, before Done closes the dialog.
    for (const key of ['Year', 'Customer', 'Customer']) {
      await binding.nth(1).click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.getByRole('option', { name: key, exact: true }).click();
      await expect(binding.nth(1)).toHaveText(key);
      // A pointer pick, of a new value or the one the select holds, closes the list and leaves
      // the focus on the select, so the next key reaches the dialog.
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(binding.nth(1)).toBeFocused();
    }
    await closeWidgetDialog(page, lang);

    // --- Save: the new dashboard's page, its three tiles ---
    await save(page);
    await expect(page).toHaveURL(/\/1\/dashboards\/\d+(?:$|[?#])/);
    const id = Number(/\/dashboards\/(\d+)/.exec(new URL(page.url()).pathname)![1]);
    saved = { id, title, widgetIds: [] };
    await expect(page.locator(DASHBOARD.tile)).toHaveCount(3);

    // --- The stored dashboard: §10.2's parameters, its three widgets, and the binding ---
    const stored = await readDashboard(page, client, id);
    expect(stored.title1).toBe(title);
    expect(JSON.parse(stored.parametersJson ?? 'null')).toMatchObject([
      { key: 'Customer', type: 'Numeric', entity: 'acme.Customer' },
      { key: 'Year', type: 'Numeric', required: true },
    ]);
    expect(
      (JSON.parse(stored.parametersJson!) as { required?: boolean }[])[0]!.required ?? false,
      'Customer is optional',
    ).toBe(false);
    const pivot = await reportId(page, client, SALES_BY_CENTER);
    const exposure = stored.widgets.find((widget) => widget.reportKey === CREDIT_EXPOSURE_KEY);
    expect(
      stored.widgets
        .map((widget) => [widget.type, widget.reportId ?? widget.reportKey ?? null])
        .sort(),
    ).toEqual(
      [
        ['core.assignments-to-me', null],
        ['core.report', CREDIT_EXPOSURE_KEY],
        ['core.report', pivot],
      ].sort(),
    );
    expect(JSON.parse(exposure!.settingsJson ?? 'null')).toMatchObject({
      bindings: { Customer: { parameter: 'Customer' } },
    });
  });

  test('two contexts edit it at once, and the later save meets the conflict, whose Reload shows the saved layout', async ({
    page,
    cast,
    lang,
    text,
    newContext,
  }) => {
    // Two contexts, each signed in and each opening the editor: more than the default 60 s can hold.
    test.setTimeout(120_000);
    saved = await saveSalesOverview(page, client);
    const [, , assignments] = saved.widgetIds as [number, number, number];
    const other = await (await newContext()).newPage();
    try {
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
    } finally {
      // Its held writes are aborted, not left to reach the shared administrator's preferences.
      await releaseUserWrites(other);
    }
  });

  test("a share reaches the viewer's bell, whose row opens the dashboard with the lock on the tiles the viewer may not read", async ({
    page,
    cast,
    lang,
    newContext,
  }) => {
    // Two sign-ins, a warm-up and the bell's wait of up to 30 s, the job poller's longest
    // interval, besides the tiles' settles: more than the default 60 s can hold.
    test.setTimeout(150_000);
    saved = await saveSalesOverview(page, client);
    const [pivot, exposure, assignments] = saved.widgetIds as [number, number, number];
    await page.goto(`/1/dashboards/${saved.id}?p.Year=${YEAR}`);
    await tilesSettled(page);

    // --- Share with the auditor, who may read users only, and save ---
    await dashboardAction(page, 'dashboard.share').click();
    const dialog = page.locator('tm-share-dialog');
    await expect(dialog.locator('[data-tm-people]')).toBeVisible();
    const picker = dialog.locator('tm-sharing-picker input').first();
    // The field shows once the dialog's reads land, and the dialog reads nothing again while it
    // is open, so the first search is answered: a plain wait for its option.
    await picker.fill(cast.auditor.split('@')[0]!);
    await page.getByRole('option').filter({ hasText: cast.auditor }).click();
    await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
    // The picker's list stays open for more people; a click on the section's heading closes it.
    await dialog.locator('[data-tm-people] .tm-share-dialog__heading').click();
    await dialog.locator('[data-tm-save]').click();
    await expect(dialog.locator('[data-tm-save]')).toBeDisabled();
    await dialog.locator('[data-tm-cancel]').click();
    await expect(dialog).toBeHidden();

    // --- The auditor's bell lists the share, and its row opens the dashboard ---
    // The viewer is warmed first: in a cold context the open route's chunks load over the network
    // while the worker caches the shell, about 1.6 s between the row's click and the route's read
    // on four workers, and past 5 s under a full run's load. Warm, the route reads the
    // notification and redirects within 30 ms.
    const viewer = await (await newContext()).newPage();
    // The auditor's own preference writes, such as the recents, are held: the principal is shared.
    await holdUserWrites(viewer.context());
    try {
      await signInAs(viewer, cast.auditor);
      await warmUp(viewer, '/1');
      await viewer.goto('/1');
      await attentionButton(viewer, 'bell').click();
      const row = attentionPanel(viewer, 'bell')
        .locator('[data-tm-row]')
        .filter({ hasText: saved.title });
      // A job of its own delivers the notification, nudged by the share; un-nudged, the worker's
      // poll picks it up within its 30 s ceiling, and the open panel takes it as the hub says so.
      await expect(row).toBeVisible({ timeout: 30_000 });
      await row.locator('[data-tm-row-control]').first().click();
      // The row opens through the notification's own address, which marks it read and redirects.
      await expect(viewer).toHaveURL(new RegExp(`/1/dashboards/${String(saved.id)}(?:$|[?#])`));

      // --- Both report tiles show the lock; My assignments is the auditor's own ---
      await tilesSettled(viewer);
      for (const id of [pivot, exposure]) {
        await expect(tile(viewer, id).locator('tm-empty-state')).toContainText(
          DASHBOARD_TEXT[lang].forbidden,
        );
      }
      await expect(tile(viewer, assignments).locator('tm-assignments-widget')).toBeVisible();

      // --- The share dialog warns, per tile, that the auditor cannot see its data ---
      await dashboardAction(page, 'dashboard.share').click();
      await expect(dialog.locator('[data-tm-people] [data-tm-grant]')).toHaveCount(1);
      // One warning per securable of the report tiles, each naming its tile: the pivot's root and
      // the credit exposure report's own securable, which only roles grant. They come in the order
      // of each one's tile by id, which a save of several widgets need not assign in their order.
      const named = [
        { id: pivot, title: REPORT_TEXT[lang].salesByCenter },
        { id: exposure, title: REPORT_TEXT[lang].creditExposure },
      ].sort((a, b) => a.id - b.id);
      await expect(dialog.locator('[data-tm-warning]')).toHaveCount(2);
      for (const [index, { title }] of named.entries()) {
        await expect(dialog.locator('[data-tm-warning]').nth(index)).toContainText(title);
      }
    } finally {
      await releaseUserWrites(viewer);
    }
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

    // The dashboard's read lists the stored pivot's parameters from its document, so the tile
    // binds its Year to the dashboard's Year of the same key.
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

    // --- Each parameter's label fields: "Label" with each language's symbol, as the title's read ---
    const titles = settings.locator(
      '[data-field="title1"] .tm-form-field__label, [data-field="title2"] .tm-form-field__label',
    );
    // A pattern meets the label's raw text, so it allows the template's surrounding spaces.
    await expect(titles).toHaveText([/\(E\)\s*$/, /\(ع\)\s*$/]);
    for (const key of ['Customer', 'Year']) {
      const row = settings.locator(`[data-parameter="${key}"] .tm-dashboard-settings__row`).first();
      // The row's first field is the key's; the label fields follow it.
      await expect(row.locator('.tm-form-field__label'), `${key}'s fields`).toHaveText([
        /\S/,
        ...PARAMETER_LABELS[lang],
      ]);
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
    const reads = await serveSummaries(page.context(), summaries);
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
    const booted = reads.assignments;
    await page.goto('/1');
    await expect(heading).toBeVisible();
    // The boot's own read is answered and the hub is up before the summary changes, so the row
    // can come only from the read the event starts.
    await expect.poll(() => reads.assignments).toBeGreaterThan(booted);
    await hub.connected();
    await expect(rows).toHaveCount(0);
    summaries.assignments = assignmentsSummary(1, 1, [servedAssignment(9_521)]);
    const changed = reads.assignments;
    await hub.send('assignments.changed');
    await expect(rows).toHaveCount(1);
    expect(reads.assignments, 'the event read the summary again').toBeGreaterThan(changed);

    // --- Warm, with every server request held: the home and the assignment, from the device ---
    const hold = await holdNetwork(page);
    await page.goto('/1', { waitUntil: 'commit' });
    await expect(heading).toBeVisible();
    await expect(page.locator('tm-dashboard-tile')).toHaveCount(3);
    await expect(rows).toHaveCount(1);
    await hold.release();
  });
});
