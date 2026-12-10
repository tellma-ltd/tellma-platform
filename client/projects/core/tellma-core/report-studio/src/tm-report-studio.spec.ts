// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { HarnessPredicate, TestKey } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import type { TmJson, TmJsonObject, TmReportDocument } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import {
  TmDetailsPageHarness,
  type TmFakeApiCall,
  TmReportStudioHarness,
  type TmReportStudioItemHarness,
  TmShareDialogHarness,
  tmReportResultFixture,
} from '@tellma/core-testing';
import { TmButtonHarness, TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';

// The report studio on a routed app with a scripted server, over the
// recorded customer model: create mode at /reports/new with ?root= (clean)
// and ?clone= (its titles prefixed), the Root select's stacks and child
// surfaces, its focus and its confirmation, the "Add to" menu's targets per
// report type (date parts never among the measures, a count named as one),
// drops at their index with the hint, the sum zone and a refused drop, the
// default display and the default title as placeholders, the totals switch
// unavailable with its reason until a column aggregates and turned off with
// the last one, the Labels table's fill from the preview up to its cap and
// its labels dropped with the enum display, each type's terms kept across
// a switch, a create's save landing on the edit studio with no read and no
// run, its layout and open item kept and "Report saved." said once, a
// dimension's auto-expand and tree saved off and read back, a chart's
// save, the edit page in edit mode after Save and after Cancel with an
// editor kept open through a title edit and through a save the server
// normalizes, its Share and its gate with a tenant's reason, its draft under
// the studio's own key, and a standard report's read-only notice, with no
// copy offered to a user who may not create. The panel's glyphs mirror in
// right-to-left text; the term lists are headings and their items are named
// by label, expression and tags; an item's preview is the column naming its
// own field, so a removal or an edit since the run leaves it none; an enum
// property shows its named labels until a table is chosen; and a field of
// the single row's navigation joins its attributes.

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
   * @param options - The rig's other options, such as the user's grants or the tenant's state.
   */
  async function start(refused: Readonly<Record<string, string>> = {}, options: TmEntityRigOptions = {}): Promise<void> {
    rig = await tmEntityRig({ access: { isSystem: true }, labels: { en: LABELS }, ...options });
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

  /**
   * Scripts `reports/save` to answer a create with report 9 as written.
   */
  function savesAs9(): void {
    rig.api.respond('reports/save', (call: TmFakeApiCall) => {
      const entity = (call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]!;
      return read({ ...entity, id: 9, title: 'Credit' });
    });
  }

  /**
   * Starts dragging a field of the picker.
   *
   * @param key - The field's key.
   * @returns The drag's data, which the drop events carry.
   */
  function dragField(key: string): DataTransfer {
    const data = new DataTransfer();
    const row = document.querySelector(`tm-path-picker .tm-tree__item[data-key="${CSS.escape(key)}"] > .tm-tree__row .tm-path-picker__row`)!;
    row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: data }));
    return data;
  }

  /**
   * Drags over a target and drops on it; the drop reaches the window, which ends the drag.
   *
   * @param target - The element the events go to.
   * @param data - The drag's data.
   * @param clientY - Where, vertically.
   */
  function drop(target: Element, data: DataTransfer, clientY = 0): void {
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data, clientY }));
    }
  }

  /**
   * Scripts `reports/run` to answer with a list of customers' credit limits and codes.
   */
  function runsCreditAndCode(): void {
    rig.api.respond('reports/run', () =>
      tmReportResultFixture('List', {
        root: 'acme.Customer',
        columns: [{ path: 'CreditLimit', type: 'Numeric', scale: 2 }, { path: 'Code' }],
        rows: [
          ['100', 'Acme'],
          ['200', 'Beta'],
        ],
      }),
    );
  }

  /**
   * Runs the preview and waits for its result.
   *
   * @param harness - The studio.
   */
  async function refreshed(harness: TmReportStudioHarness): Promise<void> {
    const before = calls('reports/run').length;
    await harness.refresh();
    await tmSettleUntil(() => calls('reports/run').length === before + 1 && document.querySelector('tm-report-host tm-skeleton') === null, 'the preview runs');
  }

  /**
   * Opens a term's editor and waits for it.
   *
   * @param harness - The studio.
   * @param list - The term's list.
   * @param index - The term's position.
   * @returns The editor's harness.
   */
  async function openItem(harness: TmReportStudioHarness, list: 'columns' | 'rows', index: number): Promise<TmReportStudioItemHarness> {
    await harness.openTerm(list, index);
    await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
    return (await harness.getItem())!;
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
    it("preselects the query's root with no unsaved changes, lists the readable stacks and child surfaces, and shows no Share", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');

      expect(await harness.getRoot()).toBe('Customers');
      expect(await harness.getKind()).toBe('List');
      expect(await harness.getRootOptions()).toEqual(expect.arrayContaining(['Customers', 'Customer contact · Customers']));
      expect(await harness.getSplitter()).not.toBeNull();
      expect(await harness.hasShare()).toBe(false);
      expect(await harness.getPreviewEmpty()).toBe('Refresh to preview the report.');
      expect(calls('reports/run')).toEqual([]);
      expect(await (await page()).getBadges()).not.toContain('Unsaved changes');

      await harness.addField('Name', 'Columns');
      await tmSettle();
      expect(await (await page()).getBadges()).toContain('Unsaved changes');
    });

    it('focuses the Root select when the query names no root', async () => {
      await start();
      await open('/17/reports/new');
      await tmSettleUntil(() => document.activeElement?.closest('.tm-report-studio__root') !== null && document.activeElement !== null, 'the Root select takes focus');
      expect(document.activeElement?.closest('.tm-report-studio__root')).not.toBeNull();
    });

    it("mirrors the panel's hide and show glyphs in right-to-left text", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.toggleColumn('fields');
      await tmSettle();
      const glyphs = [...document.querySelectorAll('tm-report-studio tm-icon.tm-icon--mirror > .tm-icon__svg')];
      // The definition column's hide button and the fields column's rail.
      expect(glyphs.length).toBe(2);
      document.documentElement.dir = 'rtl';
      try {
        expect(glyphs.map((glyph) => getComputedStyle(glyph).transform)).toEqual(['matrix(-1, 0, 0, 1, 0, 0)', 'matrix(-1, 0, 0, 1, 0, 0)']);
      } finally {
        document.documentElement.removeAttribute('dir');
      }
    });

    it("prefixes a copy's titles with Copy of", async () => {
      await start();
      await open('/17/reports/new?clone=5');
      await tmSettleUntil(() => document.querySelector<HTMLInputElement>('tm-studio-definition input[placeholder]')?.value !== '', 'the copy lands');
      expect(document.querySelector<HTMLInputElement>('tm-studio-definition input[placeholder]')!.value).toBe('Copy of Credit by customer');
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
      expect(await targets(harness, 'Name')).toEqual(['Columns', 'Columns (count)', 'Filter', 'Having']);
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

    it('drops a field at its index with the hint, adds a sum on the sum zone, and refuses a date part there', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await harness.addField('Name', 'Columns');
      await harness.addField('Code', 'Columns');
      await tmSettle();
      const list = document.querySelector('tm-studio-terms[data-list="columns"]')!;
      const frame = list.querySelector('.tm-reorder-list__frame')!;

      // Between the two columns: the hint shows while the drag is in flight.
      let data = dragField('CustomerType');
      await tmSettle();
      expect(list.querySelector('.tm-studio-terms__hint')?.textContent?.trim()).toBe('Drop to add');
      const second = list.querySelectorAll('.tm-reorder-list__row')[1]!.getBoundingClientRect();
      drop(frame, data, second.top + second.height / 2 - 1);
      await tmSettle();
      expect(await harness.getTermTexts('columns')).toEqual(['Name', 'CustomerType', 'Code']);
      expect(list.querySelector('.tm-studio-terms__hint')).toBeNull();

      // The sum zone adds the sum of a number, at the end.
      data = dragField('CreditLimit');
      await tmSettle();
      drop(list.querySelector('.tm-studio-terms__sum')!, data);
      await tmSettle();
      expect(await harness.getTermTexts('columns')).toEqual(['Name', 'CustomerType', 'Code', 'sum(CreditLimit)']);

      // A date part is no measure: the sum zone refuses it.
      await expand(harness, 'CreatedAt');
      data = dragField('startOfMonth(local(CreatedAt))');
      await tmSettle();
      expect(list.querySelector('.tm-studio-terms__hint')?.textContent?.trim()).toBe('Drop to add');
      drop(list.querySelector('.tm-studio-terms__sum')!, data);
      await tmSettle();
      expect((await harness.getTermTexts('columns')).length).toBe(4);
      expect(telemetry('tm.studio.field-added').filter(({ via }) => via === 'drag')).toEqual([
        { via: 'drag', target: 'columns' },
        { via: 'drag', target: 'sum' },
      ]);
    });
  });

  describe('the definition', () => {
    it("adds a field of the single row's navigation to its attributes through Add to", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Pivot');
      await harness.addField('Currency', 'Rows');
      await tmSettle();
      await expand(harness, 'Currency');
      expect(await targets(harness, 'Name')).not.toContain('Attributes');

      await harness.addField('Currency.Name', 'Attributes');
      await tmSettle();
      expect(await harness.getTermTexts('attributes')).toEqual(['Currency.Name']);
    });

    it('makes each term list a heading, and names each item by its label, expression and tags', async () => {
      await start();
      const harness = await open('/17/reports/new?root=gl.Center');
      await harness.switchKind('Pivot');
      await harness.addField('Parent', 'Rows');
      await tmSettle();
      const item = await openItem(harness, 'rows', 0);
      await (await item.getSwitch('expand'))!.toggle();
      await tmSettle();

      const section = document.querySelector('tm-studio-terms[data-list="rows"]')!.closest('section')!;
      const heading = document.getElementById(section.getAttribute('aria-labelledby')!)!;
      expect([heading.tagName, heading.getAttribute('aria-hidden'), heading.textContent?.trim()]).toEqual(['H3', null, 'Rows']);
      const button = document.querySelector('tm-studio-terms[data-list="rows"] .tm-studio-terms__open')!;
      const name = button
        .getAttribute('aria-labelledby')!
        .split(' ')
        .map((id) => document.getElementById(id)!.textContent!.replace(/\s+/g, ' ').trim())
        .join(' ');
      expect([button.hasAttribute('aria-label'), name]).toEqual([false, `Edit ${(await harness.getTerms('rows'))[0]} Parent Collapsed`]);
    });

    it("reads a term's preview by the field it names, so a removal leaves the next term its own type and values", async () => {
      await start();
      runsCreditAndCode();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('CreditLimit', 'Columns');
      await harness.addField('Code', 'Columns');
      await refreshed(harness);
      await harness.removeTerm('columns', 0);
      await tmSettle();

      const item = await openItem(harness, 'columns', 0);
      const display = (await item.getSelect('display'))!;
      expect(await display.getTriggerText()).toBe('Text (default)');
      expect(await item.getDecimalsPlaceholder()).toBeNull();
      await display.selectOption('Labels');
      await tmSettle();
      await item.clickButton('Fill from preview');
      await tmSettle();
      expect(await item.getChoiceValues()).toEqual(['Acme', 'Beta']);
    });

    it("drops a display the term's new field does not take, though the preview ran on the old one", async () => {
      await start();
      runsCreditAndCode();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('CreditLimit', 'Columns');
      await refreshed(harness);
      const item = await openItem(harness, 'columns', 0);
      await (await item.getSelect('display'))!.selectOption('Percent');
      await tmSettle();

      await (await item.getExpression()).setValue('Code');
      await tmSettle();
      savesAs9();
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect(written(calls('reports/save')[0]!).list?.columns).toEqual([{ path: 'Code' }]);
    });

    it("shows an enum property's named labels by default, and a table of labels only once chosen", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('CustomerType', 'Columns');
      await tmSettle();
      const item = await openItem(harness, 'columns', 0);
      const labels = (await item.getSelect('enumName'))!;
      expect([await labels.getTriggerText(), document.querySelector('.tm-studio-item-editor__choices')]).toEqual(['acme.CustomerType', null]);

      await labels.selectOption('A table of labels');
      await tmSettle();
      expect(document.querySelector('.tm-studio-item-editor__choices')).not.toBeNull();
      expect(await item.getChoiceValues()).toEqual([]);
      await labels.selectOption('acme.CustomerType');
      await tmSettle();
      expect(document.querySelector('.tm-studio-item-editor__choices')).toBeNull();
    });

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

      // The last measure going turns totals off, so the save writes none.
      await harness.removeTerm('columns', 1);
      await tmSettle();
      expect([await totals.isChecked(), native.getAttribute('aria-disabled')]).toEqual([false, 'true']);
      savesAs9();
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect(written(calls('reports/save')[0]!)).toEqual({ formatVersion: 1, summary: { columns: [{ path: 'Name' }] } });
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
      await harness.addField('Name', 'Columns (count)');
      await harness.refresh();
      await tmSettleUntil(() => calls('reports/run').length === 1 && document.querySelector('tm-report-host tm-skeleton') === null, 'the preview runs');
      await harness.openTerm('columns', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const item = (await harness.getItem())!;
      // The property's enum shows by default; the author picks a table of labels.
      await (await item.getSelect('enumName'))!.selectOption('A table of labels');
      await tmSettle();

      await item.clickButton('Fill from preview');
      await tmSettle();
      expect((await item.getChoiceValues()).length).toBe(100);
      expect(await item.getStatus()).toBe('100 labels added. A report keeps at most 100 labels: the rest were left out.');
      expect(await item.isButtonDisabled('Add a label')).toBe(true);

      // Text shows no labels, so it keeps none: the save would refuse them out of sight.
      await (await item.getSelect('display'))!.selectOption('Text');
      await tmSettle();
      expect(await item.getChoiceValues()).toEqual([]);
      savesAs9();
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect((written(calls('reports/save')[0]!).summary?.columns[0])).toEqual({ path: 'CustomerType', display: 'text' });
    });
  });

  describe('saving', () => {
    it('lands a create on the edit studio with no read and no run, keeping the layout, the terms and the open item, and says Report saved once', async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await harness.switchKind('Summary');
      await harness.addField('CreditLimit', 'Columns (sum)');
      await tmSettle();
      await harness.openTerm('columns', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const splitter = (await harness.getSplitter())!;
      await splitter.focus();
      await splitter.press('ArrowRight');
      const size = await splitter.getValue();
      await harness.toggleColumn('fields');
      await tmSettle();
      savesAs9();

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
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the open item carries over');
      expect(await (await (await landed.getItem())!.getExpression()).getValue()).toBe('sum(CreditLimit)');
      // The host's status region says the studio's words, once; the studio says nothing of its own.
      expect(await (await page()).getStatus()).toBe('Report saved.');
      expect(document.querySelector('.cdk-live-announcer-element')?.textContent ?? '').not.toContain('saved');
      expect(await landed.hasShare()).toBe(true);
      await landed.switchKind('List');
      await tmSettle();
      expect(await landed.getTermTexts('columns')).toEqual(['Name']);
    });

    it("saves a dimension's auto-expand and tree turned off, reads them back, and turns them on again", async () => {
      await start();
      const harness = await open('/17/reports/new?root=gl.Center');
      await harness.switchKind('Pivot');
      await harness.addField('Code', 'Rows');
      await tmSettle();
      await harness.openTerm('rows', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      let item = (await harness.getItem())!;
      await (await item.getExpression()).setValue('Parent');
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor [data-field="tree"]') !== null, 'the tree switch shows');
      item = (await harness.getItem())!;
      const [expandSwitch, treeSwitch] = [(await item.getSwitch('expand'))!, (await item.getSwitch('tree'))!];
      expect([await expandSwitch.isChecked(), await treeSwitch.isChecked()]).toEqual([true, true]);
      await expandSwitch.toggle();
      await treeSwitch.toggle();
      await tmSettle();
      savesAs9();

      await save();
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/9/studio', 'the edit studio opens');
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor [data-field="tree"]') !== null, 'the open item carries over');
      expect(written(calls('reports/save')[0]!).pivot).toEqual({ rows: [{ path: 'Parent', expand: false, tree: false }], columns: [], measures: [] });
      const landed = await studio();
      expect(await landed.getTerms('rows')).toEqual([expect.any(String)]);
      expect(document.querySelector('tm-studio-terms[data-list="rows"] .tm-studio-terms__tags')?.textContent).toMatch(/Flat\s*Collapsed/);
      const reopened = (await landed.getItem())!;
      expect([await (await reopened.getSwitch('expand'))!.isChecked(), await (await reopened.getSwitch('tree'))!.isChecked()]).toEqual([false, false]);

      await (await reopened.getSwitch('expand'))!.toggle();
      await tmSettle();
      await (await page()).click('save');
      await tmSettleUntil(() => calls('reports/save').length === 2, 'the second save goes');
      expect(written(calls('reports/save')[1]!).pivot?.rows).toEqual([{ path: 'Parent', tree: false }]);
    });

    it("saves a chart's dimensions and measure", async () => {
      await start();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Chart');
      await harness.addField('CustomerType', 'Dimensions');
      await harness.addField('CreditLimit', 'Measure (sum)');
      await tmSettle();
      savesAs9();

      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect(written(calls('reports/save')[0]!)).toEqual({
        formatVersion: 1,
        chart: { type: 'column', dimensions: [{ path: 'CustomerType' }], measure: { expr: 'sum(CreditLimit)' } },
      });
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

    it("keeps an item's editor open while the author types in General", async () => {
      await start();
      const harness = await open('/17/reports/5/studio');
      await harness.openTerm('columns', 1);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const title = document.querySelector<HTMLInputElement>('tm-studio-definition input[placeholder]')!;
      for (const text of ['Credit by customer!', 'Credit by customer!!']) {
        title.value = text;
        title.dispatchEvent(new Event('input', { bubbles: true }));
        await tmSettle();
        expect(document.querySelector('tm-studio-item-editor')).not.toBeNull();
      }
      expect(await (await (await harness.getItem())!.getExpression()).getValue()).toBe('sum(CreditLimit)');
    });

    it("keeps the open item's editor through a save the server normalizes", async () => {
      await start();
      // The filter names a parameter the document does not declare; the save's read-back declares it.
      const named = { ...DOCUMENT, filter: 'CreditLimit > @min' };
      rig.api.respond('reports/get', () => read({ definitionJson: JSON.stringify(named) }));
      rig.api.respond('reports/save', () => read({ definitionJson: JSON.stringify({ ...named, parameters: [{ key: 'min', type: 'Numeric' }] }) }));
      const harness = await open('/17/reports/5/studio');
      await openItem(harness, 'columns', 1);
      const title = document.querySelector<HTMLInputElement>('tm-studio-definition input[placeholder]')!;
      title.value = 'Credit by customer!';
      title.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();

      await (await page()).click('save');
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      await tmSettle();
      expect(document.querySelector('tm-studio-item-editor')).not.toBeNull();
      expect(await (await (await harness.getItem())!.getExpression()).getValue()).toBe('sum(CreditLimit)');
    });

    for (const [state, reason] of [
      ['ReadOnly', 'is read-only.'],
      ['Frozen', 'is under maintenance.'],
    ] as const) {
      it(`keeps Share in a ${state} tenant, unavailable with the tenant's reason`, async () => {
        await start({}, { state });
        const harness = await open('/17/reports/5/studio');
        expect(await harness.hasShare()).toBe(true);
        const share = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(new HarnessPredicate(TmButtonHarness, { selector: '.tm-report-studio__share' }));
        expect(await share.getDisabledReason()).toContain(reason);
      });
    }

    it("opens the share dialog from the edit page's Share, which the record's refusals hide", async () => {
      await start();
      const harness = await open('/17/reports/5/studio');
      await harness.share();
      await tmSettleUntil(() => document.querySelector('tm-share-dialog-body') !== null, 'the dialog opens');
      expect(await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness)).toBeTruthy();

      TestBed.resetTestingModule();
      await start({ 'action:share': 'Not yours to share.', 'action:publish': 'Not yours to publish.' });
      expect(await (await open('/17/reports/5/studio')).hasShare()).toBe(false);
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

    it('offers no copy to a user who may not create reports', async () => {
      await start(
        {},
        {
          access: {
            isSystem: false,
            securables: [
              { resource: 'core.Report', action: 'Read', hasFilter: false },
              { resource: 'acme.Customer', action: 'Read', hasFilter: false },
            ],
          },
        },
      );
      const harness = await open('/17/reports/5/studio');
      expect([await harness.getNotice(), await harness.getCopyHref(), await harness.hasShare()]).toEqual(['You can view this report.', null, false]);
    });
  });
});
