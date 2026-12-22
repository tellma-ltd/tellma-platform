// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { tmCodedReport, tmFeature, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmLauncher } from '@tellma/core/shell';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { TmSearchPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The reports page over the stored reports, with a scripted server: each
// tab's filter (Mine's Queryex, Shared's named filter), only stored reports
// on every tab with a coded report declared, its columns with the Standard
// badge and the owner's avatar keyed by the owner's record, no Share or Publish in the selection's actions, the empty states,
// and the launcher line under the rows and in each empty state.

/** A stored report's row, by the query's terms. */
type TmReportRow = Readonly<Record<string, string | number | null>>;

/** Two stored reports: Ahmad's summary and a standard list. */
const REPORTS: readonly TmReportRow[] = [
  { Id: 5, Title1: 'Sales by region', Kind: 'Summary', Root: 'acme.Customer', OwnerId: 1, 'Owner.Id': 1, 'Owner.Name1': 'Ahmad', ModifiedAt: '2026-12-01T08:00:00Z' },
  { Id: 6, Title1: 'Customer list', Kind: 'List', Root: 'acme.Customer', OwnerId: null, 'Owner.Id': null, 'Owner.Name1': null, ModifiedAt: '2026-11-01T08:00:00Z' },
];

/** The labels the page reads from the server. */
const LABELS = {
  Core_Report: 'Report',
  Core_Report_Plural: 'Reports',
  Core_Report_Tab_All: 'All',
  Core_Report_Tab_Mine: 'Mine',
  Core_Report_Tab_Shared: 'Shared with me',
  Action_Share: 'Share',
  Action_Publish: 'Publish',
  Action_Transfer: 'Change owner',
  Acme_Report_CreditExposure: 'Credit exposure',
};

/**
 * The answer of a reports query: each row's terms in the select's order, and the count.
 *
 * @param rows - The rows.
 * @returns The responder.
 */
function answer(rows: readonly TmReportRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const terms = String((call.body as TmJsonObject)['select']).split(',');
    const set: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: term === 'Id' || term.endsWith('Id') ? 'Numeric' : 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: rows.map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows: set, count: rows.length } as unknown as TmJsonObject;
  };
}

describe('the reports page', () => {
  let rig: TmEntityRig;
  let page: TmSearchPageHarness;

  /**
   * Opens the reports page with a coded report declared beside the stored ones.
   *
   * @param rows - The stored reports the server holds.
   */
  async function open(rows: readonly TmReportRow[] = REPORTS): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: { en: LABELS },
      metadata: {
        codedReports: [
          {
            key: 'acme-credit-exposure',
            feature: 'acme',
            route: 'acme-reports/credit-exposure',
            securable: ['acme.Customer', 'Read'],
            kind: 'Summary',
            titleKey: 'Acme_Report_CreditExposure',
            export: 'Platform',
            parameters: [],
          },
        ],
      },
      features: [tmFeature({ key: 'gl', reports: [tmCodedReport('acme-credit-exposure', {})] })],
    });
    rig.api.respond('reports/query', answer(rows));
    await rig.router.navigateByUrl('/17/reports');
    await tmSettleUntil(() => document.querySelector('tm-reports-page-body') !== null && queries().length > 0, 'the reports page reads');
    await tmSettleUntil(() => document.querySelector('tm-reports-page-body [data-tm-skeleton]') === null, 'the rows land');
    await tmSettle();
    page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  }

  /** The reports queries so far, by their bodies. */
  function queries(): TmJsonObject[] {
    return rig.api
      .calls()
      .filter((call) => call.route === 'reports/query')
      .map((call) => call.body as TmJsonObject);
  }

  /** The titles the grid shows. */
  function titles(): string[] {
    return [...document.querySelectorAll<HTMLElement>('tm-reports-page-body [data-tm-title]')].map((cell) => cell.textContent.replace(/\s+/g, ' ').trim());
  }

  /** The viewport before the tests, restored after each. */
  let viewport: [number, number];

  beforeEach(async () => {
    viewport = [window.innerWidth, window.innerHeight];
    // From lg, the tabs show as a segmented control beside the toolbar.
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

  it("filters each tab: All by nothing, Mine by the owner, Shared with me by the stack's named filter", async () => {
    await open();
    expect(await page.getTabLabels()).toEqual(['All', 'Mine', 'Shared with me']);
    expect(queries().at(-1)).not.toHaveProperty('namedFilters');
    expect(JSON.stringify(queries().at(-1)!['filters'] ?? [])).not.toContain('OwnerId');

    await page.selectTab('Mine');
    await tmSettleUntil(() => JSON.stringify(queries().at(-1)!['filters'] ?? []).includes('OwnerId = me()'), 'Mine reads');
    await page.selectTab('Shared with me');
    await tmSettleUntil(() => queries().at(-1)!['namedFilters'] !== undefined, 'Shared with me reads');
    expect(queries().at(-1)!['namedFilters']).toEqual(['shared-with-me']);
    expect(JSON.stringify(queries().at(-1)!['filters'] ?? [])).not.toContain('OwnerId');
  });

  it('lists the stored reports only, on every tab, never a coded one', async () => {
    await open();
    for (const tab of ['All', 'Mine', 'Shared with me']) {
      await page.selectTab(tab);
      await tmSettle();
      expect(titles()).toEqual(['Sales by region', 'Customer listStandard']);
      expect(document.querySelector('tm-reports-page-body')!.textContent).not.toContain('Credit exposure');
    }
    // Every read is the stored reports' own.
    expect(rig.api.calls().filter((call) => call.route.startsWith('acme-reports/'))).toEqual([]);
  });

  it('shows the owner, or a dash for a standard report, and links each title to its page', async () => {
    await open();
    const links = [...document.querySelectorAll<HTMLAnchorElement>('tm-reports-page-body [data-tm-title] a')].map((link) => link.getAttribute('href'));
    expect(links).toEqual(['/17/reports/5', '/17/reports/6']);
    expect(document.querySelectorAll('tm-reports-page-body [data-tm-standard]')).toHaveLength(1);
  });

  it("colours the owner's avatar by the owner's record key", async () => {
    await open();
    const body = rig.router.fixture.debugElement.query(By.css('tm-reports-page-body'));
    const avatars = body.queryAll(By.directive(TmAvatar)).map((avatar) => avatar.componentInstance as TmAvatar);
    expect(avatars.map((avatar) => [avatar.name(), avatar.colorKey()])).toEqual([['Ahmad', 'core.User:1']]);
  });

  it('offers no Share or Publish among the selection actions, and offers Change owner', async () => {
    await open();
    await page.toggleRowSelected(0);
    await tmSettle();
    await tmSettleUntil(() => document.querySelector('tm-search-bulk') !== null, 'the selection bar loads');
    const labels = await (await page.openSelectionActions()).getItemLabels();
    expect(labels).toContain('Change owner');
    expect(labels).not.toContain('Share');
    expect(labels).not.toContain('Publish');
  });

  it('opens the launcher from the line under the rows', async () => {
    await open();
    const show = vi.spyOn(TestBed.inject(TmLauncher), 'show').mockImplementation(() => undefined);
    const line = document.querySelector<HTMLButtonElement>('.tm-reports-page-body__launcher [data-tm-launcher]')!;
    expect(line.textContent.trim()).toBe('Built-in reports are in the launcher');
    line.click();
    expect(show).toHaveBeenCalledWith('link');
  });

  it("says when a tab has no reports, with the launcher line, and offers New report on Mine", async () => {
    await open([]);
    expect(document.querySelector('tm-reports-page-body tm-empty-state')!.textContent).toContain('No reports yet');
    expect(document.querySelector('tm-reports-page-body tm-empty-state [data-tm-launcher]')).not.toBeNull();
    await page.selectTab('Mine');
    await tmSettleUntil(() => document.querySelector('tm-reports-page-body tm-empty-state [data-tm-new]') !== null, 'Mine offers New report');
    expect(document.querySelector('tm-reports-page-body .tm-reports-page-body__launcher')).toBeNull();
  });
});
