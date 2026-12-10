// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { TestKey } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { TmJson, TmJsonObject, TmReportDocument } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import {
  TmDetailsPageHarness,
  type TmFakeApiCall,
  TmReportStudioHarness,
  TmShareDialogHarness,
  tmReportResultFixture,
} from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The report studio on a routed app with a scripted server, over the
// recorded customer model: create mode at /reports/new with ?root=, the
// Root select's stacks and child surfaces and its confirmation, the "Add
// to" menu's targets per report type (date parts never among the
// measures), the default display and the default title as placeholders,
// the totals switch unavailable with its reason until a column aggregates,
// the Labels table's fill from the preview up to its cap, each type's terms
// kept across a switch, a create's save landing on the edit studio with no
// read and no run and its layout kept, the edit page in edit mode after
// Save and after Cancel, its Share, its draft under the studio's own key,
// and a standard report's read-only notice.

/** A stored summary of customers: their names, and the sum of their credit. */
const DOCUMENT = {
  formatVersion: 1,
  summary: { columns: [{ path: 'Name' }, { expr: 'sum(CreditLimit)' }] },
} as unknown as TmReportDocument;

/** The stored report. */
const REPORT: TmJsonObject = {
  id: 5,
  title: 'Credit by customer',
  kind: 'Summary',
  root: 'acme.Customer',
  ownerId: 1,
  isActive: true,
  definitionJson: JSON.stringify(DOCUMENT),
  modifiedAt: '2026-12-01T08:00:00.0000000+00:00',
};

/** The labels the studio reads from the server. */
const LABELS = {
  Core_Report: 'Report',
  Core_Report_Plural: 'Reports',
  Core_Report_DefaultTitle: '{entity} – {kind, select, List {list} Summary {summary} Pivot {pivot} Chart {chart} other {report}}',
};

/**
 * The record as `reports/get` and `reports/save` return it.
 *
 * @param record - What a test changes on it.
 * @param refused - What the `permissions` extra refuses on it.
 * @returns The result.
 */
function read(record: TmJsonObject = {}, refused: Readonly<Record<string, string>> = {}): TmJsonObject {
  const id = (record['id'] as number | undefined) ?? 5;
  return {
    entities: [{ ...REPORT, ...record }],
    related: { 'core.User': [{ id: 1, name: 'Ahmad' }] },
    extras: { shares: [{ id, grants: [] }], permissions: [{ id, refused }] },
  } as unknown as TmJsonObject;
}

describe('the report studio', () => {
  let rig: TmEntityRig;

  /**
   * Starts the app with the stored report scripted.
   *
   * @param refused - What the record's `permissions` extra refuses.
   */
  async function start(refused: Readonly<Record<string, string>> = {}): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS } });
    rig.api.respond('reports/get', () => read({}, refused));
    rig.api.respond('reports/run', () => tmReportResultFixture('Summary', { id: 5, root: 'acme.Customer', columns: [{ path: 'Name' }], rows: [['Acme']] }));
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
   * Opens the studio and waits for its definition to load.
   *
   * @param url - The page's address.
   * @returns The studio's harness.
   */
  async function open(url: string): Promise<TmReportStudioHarness> {
    await TestBed.inject(Router).navigateByUrl(url);
    await tmSettleUntil(() => document.querySelector('tm-studio-definition tm-segmented') !== null, 'the definition loads');
    // Create mode's compact header ends in the action bar, which holds Save.
    if (url.includes('/new')) {
      await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the action bar loads');
    }
    await tmSettle();
    return studio();
  }

  /** The studio's harness. */
  function studio(): Promise<TmReportStudioHarness> {
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmReportStudioHarness);
  }

  /** The details page's harness. */
  function page(): Promise<TmDetailsPageHarness> {
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /** Clicks create mode's Save, on the compact header's action bar. */
  async function save(): Promise<void> {
    const bar = (await (await page()).getActionBar())!;
    const id = (await bar.getButtonIds()).find((candidate) => candidate.endsWith('.save'))!;
    await (await bar.getButton(id))!.click();
  }

  /**
   * The "Add to" menu's items for a field, closing the menu after.
   *
   * @param harness - The studio.
   * @param key - The field's key.
   * @returns The items' labels.
   */
  async function targets(harness: TmReportStudioHarness, key: string): Promise<string[]> {
    const menu = await harness.openAddTo(key);
    const labels = await menu.getItemLabels();
    await (await menu.host()).sendKeys(TestKey.ESCAPE);
    await tmSettleUntil(() => document.querySelector('.tm-menu__panel') === null, 'the menu closes');
    return labels;
  }

  /**
   * Expands a field's branch in the picker.
   *
   * @param harness - The studio.
   * @param key - The branch's key.
   */
  async function expand(harness: TmReportStudioHarness, key: string): Promise<void> {
    await (await (await harness.getPicker())!.getNode(key)).expand();
    await tmSettle();
  }

  /**
   * The telemetry items of a name, by their properties.
   *
   * @param name - The item's name.
   * @returns Their properties.
   */
  function telemetry(name: string): Readonly<Record<string, unknown>>[] {
    return rig.telemetry
      .recent()
      .filter((item) => item.name === name)
      .map(({ props }) => props);
  }

  /**
   * The document a save wrote.
   *
   * @param call - The save's call.
   * @returns The document.
   */
  function written(call: TmFakeApiCall): TmReportDocument {
    const entity = (call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]!;
    return JSON.parse(entity['definitionJson'] as string) as TmReportDocument;
  }

  /** The viewport before the tests, restored after each. */
  let viewport: [number, number];

  beforeEach(async () => {
    viewport = [window.innerWidth, window.innerHeight];
    // From md, the panel and the preview sit side by side.
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    TestBed.resetTestingModule();
    await browser.viewport(...viewport);
  });

  describe('create mode', () => {
    it("preselects the query's root, lists the readable stacks and child surfaces, and shows no Share", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');

      expect(await harness.getRoot()).toBe('Customers');
      expect(await harness.getKind()).toBe('List');
      expect(await harness.getRootOptions()).toEqual(expect.arrayContaining(['Customers', 'Customer contact · Customers']));
      expect(await harness.getSplitter()).not.toBeNull();
      expect(await harness.hasShare()).toBe(false);
      expect(await harness.getPreviewEmpty()).toBe('Refresh to preview the report.');
      expect(calls('reports/run')).toEqual([]);
    });

    it('asks before a new root clears the terms, and keeps them when the author cancels', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await tmSettle();

      await harness.chooseRoot('Customer contact · Customers');
      const confirm = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness);
      await confirm.close();
      await tmSettle();
      expect([await harness.getRoot(), await harness.getTerms('columns')]).toEqual(['Customers', ['Name']]);

      await harness.chooseRoot('Customer contact · Customers');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Change');
      await tmSettle();
      expect([await harness.getRoot(), await harness.getTerms('columns')]).toEqual(['Customer contact · Customers', []]);
    });
  });

  describe('drops and Add to', () => {
    it("offers each report type's targets that take a field, never a date part among the measures", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await expand(harness, 'CreatedAt');
      const month = 'startOfMonth(local(CreatedAt))';

      expect(await targets(harness, 'CreditLimit')).toEqual(['Columns', 'Filter']);

      await harness.switchKind('Summary');
      await tmSettle();
      expect(await targets(harness, 'CreditLimit')).toEqual(['Columns', 'Columns (sum)', 'Filter', 'Having']);
      expect(await targets(harness, month)).toEqual(['Columns', 'Filter', 'Having']);

      await harness.switchKind('Pivot');
      await tmSettle();
      expect(await targets(harness, 'CreditLimit')).toEqual(['Rows', 'Columns', 'Measures (sum)', 'Filter', 'Having']);
      expect(await targets(harness, 'Name')).toEqual(['Rows', 'Columns', 'Measures (count)', 'Filter', 'Having']);
      expect(await targets(harness, month)).toEqual(['Rows', 'Columns', 'Filter', 'Having']);

      await harness.switchKind('Chart');
      await tmSettle();
      expect(await targets(harness, 'CreditLimit')).toEqual(['Dimensions', 'Measure (sum)', 'Filter', 'Having']);
      expect(await targets(harness, month)).toEqual(['Dimensions', 'Filter', 'Having']);
    });

    it("adds a date part as its expression, a sum to a summary's columns, and a field's text to the filter", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await expand(harness, 'CreatedAt');

      await harness.addField('startOfMonth(local(CreatedAt))', 'Columns');
      await harness.addField('CreditLimit', 'Columns (sum)');
      await harness.addField('Name', 'Filter');
      await tmSettle();

      expect(await harness.getTermTexts('columns')).toEqual(['startOfMonth(local(CreatedAt))', 'sum(CreditLimit)']);
      expect(await (await harness.getFilter())!.getValue()).toContain('Name');
      expect(telemetry('tm.studio.field-added')).toEqual([
        { via: 'menu', target: 'columns' },
        { via: 'menu', target: 'sum' },
        { via: 'menu', target: 'filter' },
      ]);
    });
  });

  describe('the definition', () => {
    it('shows the default title, and a date part\'s default display, as placeholders', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await expand(harness, 'CreatedAt');
      await harness.addField('startOfMonth(local(CreatedAt))', 'Columns');
      await tmSettle();

      const title = document.querySelector<HTMLInputElement>('tm-studio-definition input[placeholder]')!;
      expect(title.placeholder).toBe('Customers – summary');

      await harness.openTerm('columns', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const display = (await (await harness.getItem())!.getSelect('display'))!;
      expect([await display.isPlaceholderShown(), await display.getTriggerText()]).toEqual([true, 'Month (default)']);
    });

    it('keeps the totals switch in place but unavailable, with its reason, until a column aggregates', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await harness.addField('Name', 'Columns');
      await tmSettle();

      const totals = (await harness.getSwitch('Show totals row'))!;
      const native = document.querySelector<HTMLInputElement>('tm-studio-definition tm-switch input')!;
      expect([native.getAttribute('aria-disabled'), native.disabled]).toEqual(['true', false]);
      expect(document.getElementById(native.getAttribute('aria-describedby')!.split(' ').at(-1)!)?.textContent?.trim()).toBe('Add a measure to show totals');
      await totals.toggle();
      expect(await totals.isChecked()).toBe(false);

      await harness.addField('CreditLimit', 'Columns (sum)');
      await tmSettle();
      expect(native.getAttribute('aria-disabled')).toBeNull();
      await totals.toggle();
      expect(await totals.isChecked()).toBe(true);
    });

    it("keeps each report type's terms through a switch, and writes the active type's alone", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await harness.switchKind('Summary');
      await tmSettle();
      expect(await harness.getTerms('columns')).toEqual([]);
      await harness.addField('CreditLimit', 'Columns (sum)');
      await harness.switchKind('Pivot');
      await tmSettle();
      await harness.addField('Name', 'Rows');

      await harness.switchKind('List');
      await tmSettle();
      expect(await harness.getTermTexts('columns')).toEqual(['Name']);
      await harness.switchKind('Summary');
      await tmSettle();
      expect(await harness.getTermTexts('columns')).toEqual(['sum(CreditLimit)']);
      await harness.switchKind('Pivot');
      await tmSettle();
      expect(await harness.getTermTexts('rows')).toEqual(['Name']);
      expect(telemetry('tm.studio.kind-switched').length).toBe(5);
    });

    it('fills the Labels table from the preview, keeping at most 100 labels', async () => {
      await start();
      const values = Array.from({ length: 120 }, (_, index) => [`Type ${index}`, String(index)]);
      rig.api.respond('reports/run', () =>
        tmReportResultFixture('Summary', {
          root: 'acme.Customer',
          columns: [{ path: 'CustomerType' }, { role: 'Measure', type: 'Numeric', path: 'Count', scale: 0 }],
          rows: values,
        }),
      );
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await harness.addField('CustomerType', 'Columns');
      await harness.addField('Name', 'Columns (sum)');
      await harness.refresh();
      await tmSettleUntil(() => calls('reports/run').length === 1 && document.querySelector('tm-report-host tm-skeleton') === null, 'the preview runs');
      await harness.openTerm('columns', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const item = (await harness.getItem())!;

      await item.clickButton('Fill from preview');
      await tmSettle();
      expect((await item.getChoiceValues()).length).toBe(100);
      expect(await item.getStatus()).toBe('100 labels added. A report keeps at most 100 labels: the rest were left out.');
      expect(await item.isButtonDisabled('Add a label')).toBe(true);
    });
  });

  describe('saving', () => {
    it('lands a create on the edit studio with no read and no run, keeping the layout and the terms', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await harness.switchKind('Summary');
      await harness.addField('CreditLimit', 'Columns (sum)');
      await tmSettle();
      const splitter = (await harness.getSplitter())!;
      await splitter.focus();
      await splitter.press('ArrowRight');
      const size = await splitter.getValue();
      await harness.toggleColumn('fields');
      await tmSettle();
      rig.api.respond('reports/save', (call: TmFakeApiCall) => {
        const entity = (call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]!;
        return read({ ...entity, id: 9, title: 'Credit' });
      });

      await save();
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/9/studio', 'the edit studio opens');
      await tmSettleUntil(() => document.querySelector('tm-studio-definition tm-segmented') !== null, 'the definition loads');
      await tmSettle();
      const landed = await studio();

      expect(written(calls('reports/save')[0]!)).toEqual({ formatVersion: 1, summary: { columns: [{ expr: 'sum(CreditLimit)' }] } });
      expect([calls('reports/get').length, calls('reports/run').length]).toEqual([0, 0]);
      expect(await (await page()).getMode()).toBe('edit');
      expect([await landed.isCollapsed('fields'), await (await landed.getSplitter())!.getValue()]).toEqual([true, size]);
      expect(await landed.getTermTexts('columns')).toEqual(['sum(CreditLimit)']);
      await landed.switchKind('List');
      await tmSettle();
      expect(await landed.getTermTexts('columns')).toEqual(['Name']);
      expect(await landed.hasShare()).toBe(true);
    });

    it('opens the edit page in edit mode, and returns to it after Save and after Cancel', async () => {
      await start();
      rig.api.respond('reports/save', () => read({ title: 'Saved' }));
      const harness = await open('/17/reports/5/studio');
      const details = await page();
      expect([await details.getMode(), await details.getCrumb(), await details.getCrumbHref()]).toEqual(['edit', 'Credit by customer', '/17/reports/5']);
      expect(await harness.getTermTexts('columns')).toEqual(['Name', 'sum(CreditLimit)']);

      await harness.removeTerm('columns', 0);
      await details.click('save');
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      await tmSettle();
      expect(await details.getMode()).toBe('edit');

      await harness.removeTerm('columns', 0);
      await details.click('cancel');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Discard changes');
      await tmSettle();
      expect(await details.getMode()).toBe('edit');
      expect(await harness.getTermTexts('columns')).toEqual(['Name', 'sum(CreditLimit)']);
    });

    it("opens the share dialog from the edit page's Share", async () => {
      await start();
      const harness = await open('/17/reports/5/studio');
      await harness.share();
      await tmSettleUntil(() => document.querySelector('tm-share-dialog-body') !== null, 'the dialog opens');
      expect(await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness)).toBeTruthy();
    });

    it("keeps an edit page's draft under the studio's own key, and restores it on return", async () => {
      await start();
      const harness = await open('/17/reports/5/studio');
      const drafts = TestBed.inject(TmDrafts);
      const key = drafts.key(17, 'core.Report/studio', 5);
      await harness.removeTerm('columns', 0);
      await tmSettleUntil(() => drafts.load(key) !== undefined, 'the draft is written');
      expect(drafts.load(drafts.key(17, 'core.Report', 5))).toBeUndefined();
      const draft = drafts.load(key) as TmJson;

      TestBed.resetTestingModule();
      await start();
      TestBed.inject(TmDrafts).save(key, draft);
      const restored = await open('/17/reports/5/studio');
      await tmSettleUntil(() => document.querySelectorAll('tm-studio-terms[data-list="columns"] .tm-studio-terms__label').length === 1, 'the draft resumes');
      expect(await restored.getTermTexts('columns')).toEqual(['sum(CreditLimit)']);
      expect(await (await page()).getNotice()).toBe('Your unsaved changes were restored.');
      expect(telemetry('tm.studio.draft-restored').length > 0).toBe(true);
    });

    it("shows a report the user may not edit read-only, with Save a copy, and its preview", async () => {
      await start({ save: 'outside-filter' });
      const harness = await open('/17/reports/5/studio');

      expect(await harness.getNotice()).toContain('You can view this report. Save a copy to change it.');
      expect(await harness.getCopyHref()).toBe('/17/reports/new?clone=5');
      expect(await harness.isPanelInert()).toBe(true);
      expect(await (await page()).getMode()).toBe('view');
      await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');
    });
  });
});
