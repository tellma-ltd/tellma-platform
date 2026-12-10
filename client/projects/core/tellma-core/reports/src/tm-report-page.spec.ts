// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, tmCodedReport, tmFeature, type TmAccessSummary, type TmJsonObject, type TmReportDocument } from '@tellma/core';
import { TmDetailsPageHarness, TmPageContextHarness, TmReportHostHarness, tmReportResultFixture, type TmFakeApiCall } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { TmReportHost } from './tm-report-host';

// The report pages on a routed app with a scripted server: a stored
// report's page inside the details host (its action bar of Share, Refresh,
// Export and the menu's Edit and Copy link, with no details.refresh; one
// Refresh reading the record again and running it under a new generation;
// Delete's announcement with no toast, and a dashboard's Report.InUse
// refusal in the error dialog; Edit in a problem state; the report page
// context), and a coded report's page under its own header (its title,
// About, and the forbidden view for a user without its securable).

/** A stored summary's document: one dimension, no parameters. */
const DOCUMENT = { formatVersion: 1, parameters: [], summary: { rows: [{ path: 'Name' }], measures: [] } } as unknown as TmReportDocument;

/** The stored report: Ahmad's summary of customers. */
const REPORT: TmJsonObject = {
  id: 5,
  title: 'Sales by region',
  description: 'Sales by region this year.',
  kind: 'Summary',
  root: 'acme.Customer',
  ownerId: 1,
  isActive: true,
  definitionJson: JSON.stringify(DOCUMENT),
  modifiedAt: '2026-12-01T08:00:00.0000000+00:00',
};

/** The coded report's metadata entry: a summary of customers that needs customer read. */
const CODED = {
  key: 'acme-credit-exposure',
  feature: 'acme',
  route: 'acme-reports/credit-exposure',
  securable: ['acme.Customer', 'Read'],
  kind: 'Summary',
  titleKey: 'Acme_Report_CreditExposure',
  descriptionKey: 'Acme_Report_CreditExposure_Description',
  export: 'Platform',
  parameters: [],
} as const;

/** The labels the pages read from the server. */
const LABELS = {
  Core_Report: 'Report',
  Core_Report_Plural: 'Reports',
  Acme_Report_CreditExposure: 'Credit exposure',
  Acme_Report_CreditExposure_Description: 'What each customer owes against its limit.',
};

/**
 * The record as `reports/get` and each action return it.
 *
 * @param record - What a test changes on it.
 * @param refused - What the `permissions` extra refuses on it.
 * @returns The result.
 */
function read(record: TmJsonObject = {}, refused: Readonly<Record<string, string>> = {}): TmJsonObject {
  return {
    entities: [{ ...REPORT, ...record }],
    related: { 'core.User': [{ id: 1, name: 'Ahmad' }] },
    extras: { shares: [{ id: 5, grants: [] }], permissions: [{ id: 5, refused }] },
  } as unknown as TmJsonObject;
}

/** A run's answer: one row. */
function ran(): unknown {
  return tmReportResultFixture('Summary', { id: 5, root: 'acme.Customer', columns: [{ path: 'Name', label: 'Name' }], rows: [['Acme']] });
}

describe('the report pages', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app with the stored and the coded report scripted.
   *
   * @param options - The rig's options over the pages' own.
   * @param refused - What the record's `permissions` extra refuses.
   */
  async function start(options: TmEntityRigOptions = {}, refused: Readonly<Record<string, string>> = {}): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      labels: { en: LABELS },
      metadata: { codedReports: [CODED] },
      features: [tmFeature({ key: 'gl', reports: [tmCodedReport('acme-credit-exposure', {})] })],
      ...options,
    });
    rig.api.respond('reports/get', () => read({}, refused));
    rig.api.respond('reports/run', () => ran());
    rig.api.respond('acme-reports/credit-exposure', () => ran());
  }

  /**
   * The calls to a route.
   *
   * @param route - The route.
   * @returns The calls, oldest first.
   */
  function calls(route: string): readonly TmFakeApiCall[] {
    return rig.api.calls().filter((call) => call.route === route);
  }

  /**
   * Opens a page and waits for its first run to land.
   *
   * @param url - The page's address.
   * @param run - The route its run calls.
   */
  async function open(url: string, run = 'reports/run'): Promise<void> {
    await rig.router.navigateByUrl(url);
    await tmSettleUntil(() => calls(run).length > 0 && document.querySelector('tm-report-host tm-skeleton') === null, 'the report runs');
    await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the action bar loads');
    await tmSettle();
  }

  /** The ids of the top page context's actions. */
  function actions(): string[] {
    return TestBed.inject(TmPageContextHarness)
      .actions()
      .map((action) => action.id);
  }

  /** The viewport before the tests, restored after each. */
  let viewport: [number, number];

  beforeEach(async () => {
    viewport = [window.innerWidth, window.innerHeight];
    // From lg, the primary actions show on the bar.
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

  describe("a stored report's page", () => {
    it("shows Share, Refresh and Export on the bar, Edit and Copy link in the menu, and no details Refresh or Edit", async () => {
      await start();
      await open('/17/reports/5');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      expect(await page.getTitle()).toContain('Sales by region');
      expect(actions()).toEqual(expect.arrayContaining(['report.share', 'report.refresh', 'report.export', 'report.edit', 'report.copy-link']));
      expect(actions()).not.toContain('details.refresh');
      expect(actions()).not.toContain('details.edit');
      expect(actions().filter((id) => id === 'report.toggle-table' || id.startsWith('report.expand') || id.startsWith('report.collapse'))).toEqual([]);
      const bar = (await page.getActionBar())!;
      expect((await bar.getButtonIds()).slice(0, 3)).toEqual(['report.share', 'report.refresh', 'report.export']);
    });

    it('reads the report again and runs it under a new generation on one Refresh', async () => {
      await start();
      await open('/17/reports/5');
      expect([calls('reports/get').length, calls('reports/run').length]).toEqual([1, 1]);
      const host = rig.router.fixture.debugElement.query((node) => node.componentInstance instanceof TmReportHost).componentInstance as TmReportHost;
      const generation = host.generation();

      await TestBed.inject(TmPageContextHarness).invoke('report.refresh');
      await tmSettleUntil(() => calls('reports/run').length === 2 && calls('reports/get').length === 2, 'the record and the run come back');
      await tmSettle();
      expect([calls('reports/get').length, calls('reports/run').length]).toEqual([2, 2]);
      expect(host.generation()).toBeGreaterThan(generation);
    });

    it('publishes the report context over the details one, with the arguments, kind and visible rows', async () => {
      await start();
      await open('/17/reports/5');
      const context = TestBed.inject(TmPageContextHarness).top()!;
      expect(context.kind).toBe('report');
      expect(context.entity).toBe('core.Report');
      expect(context.state).toEqual({ report: 5, parameters: {}, reportKind: 'Summary', asTable: false });
      expect(context.visible?.rows?.map((row) => row.cells)).toEqual([{ Name: 'Acme' }]);
      expect(context.errors).toEqual([]);
    });

    it('leaves Edit out while the record refuses save, and Share out while it refuses share and publish', async () => {
      await start({}, { save: 'outside-filter', 'action:share': 'outside-filter', 'action:publish': 'outside-filter' });
      await open('/17/reports/5');
      expect(actions()).not.toContain('report.edit');
      expect(actions()).not.toContain('report.share');
      expect(actions()).toContain('report.refresh');
    });

    it('opens the studio from Edit', async () => {
      await start();
      rig.api.respond('reports/studio', {});
      await open('/17/reports/5');
      void TestBed.inject(TmPageContextHarness).invoke('report.edit');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/5/studio', 'the studio opens');
    });

    it('offers Edit in a calculation error, which opens the studio', async () => {
      await start();
      rig.api.respond('reports/run', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-3',
            title: 'The request has errors',
            errors: [{ path: '', code: 'Report.MeasureFailed', message: 'Division by zero.', arguments: { reason: 'divide-by-zero', pointer: '/summary/measures/0' } }],
          },
        });
      });
      await rig.router.navigateByUrl('/17/reports/5');
      await tmSettleUntil(() => document.querySelector('tm-report-host [data-tm-edit]') !== null, 'the problem offers Edit');
      document.querySelector<HTMLButtonElement>('tm-report-host [data-tm-edit]')!.click();
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/5/studio', 'the studio opens');
    });

    it('deletes with the host question, then the reports page and a polite announcement, never a toast', async () => {
      await start();
      await open('/17/reports/5');
      rig.api.respond('reports/delete', null);
      rig.api.respond('reports/query', { rows: { columns: [], rows: [] }, count: 0 });
      const announce = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      void TestBed.inject(TmPageContextHarness).invoke('details.delete');
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Delete');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports', 'the reports page replaces the report');
      expect(calls('reports/delete').map((call) => call.body)).toEqual([{ ids: [5] }]);
      expect(announce).toHaveBeenCalledWith('Report deleted.', 'polite');
      expect(document.querySelector('tm-toast')).toBeNull();
    });

    it("presents a dashboard's Report.InUse refusal in the error dialog, and stays on the report", async () => {
      await start();
      await open('/17/reports/5');
      const message = 'Sales overview, Operations and 3 other dashboards show this report.';
      rig.api.respond('reports/delete', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-4',
            title: 'The request has errors',
            errors: [{ path: 'ids[0]', code: 'Report.InUse', message, arguments: { dashboards: ['Sales overview', 'Operations'], others: 3 } }],
          },
        });
      });
      void TestBed.inject(TmPageContextHarness).invoke('details.delete');
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Delete');
      await tmSettleUntil(() => document.body.textContent.includes(message), 'the error dialog names the dashboards');
      expect(document.querySelector('tm-modal-shell')).not.toBeNull();
      expect(TestBed.inject(Router).url).toBe('/17/reports/5');
      expect(document.querySelector('tm-toast')).toBeNull();
    });
  });

  describe("a coded report's page", () => {
    it('shows its title under its own header, with Refresh and Export and no Share or Edit', async () => {
      await start();
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      expect(document.querySelector('tm-report-page-body h1')!.textContent.trim()).toBe('Credit exposure');
      expect(actions()).toEqual(expect.arrayContaining(['report.refresh', 'report.export', 'report.copy-link']));
      expect(actions()).not.toContain('report.share');
      expect(actions()).not.toContain('report.edit');
      expect(TestBed.inject(TmPageContextHarness).top()!.state).toEqual(expect.objectContaining({ report: 'acme-credit-exposure', reportKind: 'Summary' }));
      // Refresh only runs it again: there is no record to read.
      await TestBed.inject(TmPageContextHarness).invoke('report.refresh');
      await tmSettleUntil(() => calls('acme-reports/credit-exposure').length === 2, 'the report runs again');
      expect(calls('reports/get')).toEqual([]);
    });

    it('says in About that it is built in, that roles grant it, and through which permission', async () => {
      await start();
      await open('/17/reports/acme-credit-exposure', 'acme-reports/credit-exposure');
      document.querySelector<HTMLButtonElement>('tm-report-page-body [data-tm-about]')!.click();
      await tmSettleUntil(() => document.querySelector('[data-tm-about-panel]') !== null, 'About opens');
      const panel = document.querySelector<HTMLElement>('[data-tm-about-panel]')!.textContent.replace(/\s+/g, ' ');
      expect(panel).toContain('Built-in');
      expect(panel).toContain('What each customer owes against its limit.');
      expect(panel).toContain('Access to it is granted through roles.');
      expect(panel).toMatch(/Permission: /);
      expect(document.querySelector<HTMLAnchorElement>('[data-tm-who]')!.getAttribute('href')).toBe('/17/access?resource=acme.Customer&action=Read');
    });

    it("shows the forbidden view, and runs nothing, for a user without the report's permission", async () => {
      const access: Partial<TmAccessSummary> = { securables: [] };
      await start({ access });
      await rig.router.navigateByUrl('/17/reports/acme-credit-exposure');
      await tmSettleUntil(() => document.querySelector('tm-report-page-body tm-error-state') !== null, 'the forbidden view shows');
      expect(document.querySelector('tm-report-page-body tm-report-host')).toBeNull();
      expect(calls('acme-reports/credit-exposure')).toEqual([]);
    });
  });

  it('draws the stored report output through the report host', async () => {
    await start();
    await open('/17/reports/5');
    const host = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmReportHostHarness);
    expect(await host.getRows()).toEqual([['Acme']]);
  });
});
