// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { HarnessPredicate, TestKey } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, type TmJson, type TmJsonObject, TmPageContexts, type TmReportDocument, ɵTmChunkRecovery } from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { ɵTM_DETAILS_CONTEXT } from '@tellma/core/details';
import {
  TmDetailsPageHarness,
  type TmFakeApiCall,
  TmReportStudioHarness,
  type TmReportStudioItemHarness,
  TmShareDialogHarness,
  tmReportResultFixture,
} from '@tellma/core-testing';
import { TmToasts } from '@tellma/core-ui/toast';
import { TmConfirmHarness, TmSelectHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmAxeViolations, tmUseTheme, tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmEndInset, tmGapOf } from '../../src/routes/tm-layout.testing.util';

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
// save, the edit page under the reports page's crumb, in edit mode after
// Save, its Cancel back on the report's page, with an editor kept open through a title edit and through a save the server
// normalizes, its Share and its gate with a tenant's reason, its draft under
// the studio's own key, and a standard report's read-only notice, with no
// copy offered to a user who may not create. The panel's glyphs mirror in
// right-to-left text; nothing in the definition and the preview takes room
// from their deferred blocks' insertion until their first update pass binds
// them; the term lists are headings and their items are named
// by label, expression and tags; an item's preview is the column naming its
// own field, so a removal or an edit since the run leaves it none; an enum
// property shows its named labels until a table is chosen; and a field of
// the single row's navigation joins its attributes.
//
// The checks: every expression on one Queryex draft, a pivot's measures and
// a totalled summary's sent as `measures` and a span mapped back to its term
// (QX4010 included), with the problems badge, its list and each section's
// count; a preview's and a save's 422 mapped by pointer to a span, a term, a
// parameter card and General; the parameter cards with their inferred
// types, a pick sent with every check, and the displays a default or an
// enum comparison proposes; a vanished name's settings kept for the session
// and handed to the edit studio, and a stored type or entity the uses
// contradict dropped; a label edit laid over the held result with no
// request, and the strip a query edit or a cleared label leaves with
// Auto-preview off; the 600 ms auto-preview, on by default, with fake
// timers: stopping a run an edit outdates, running again for a cleared
// label, format member or expansion and for a display that drops one, never
// for a chart option or a chart type with the same dimensions, and held
// back while a problem stands; the held result keeping its overlay while a
// run of an edited query loads; the studio page context and Preview in
// create mode; General's fields and the definition focused from a save's
// errors; an empty chart measure's problem focusing the fields; an order
// expression's problems from the shared check, and F8. Share is the edit
// page's action, once in the header's action bar.

/** A stored summary of customers: their names, and the sum of their credit. */
const DOCUMENT = {
  formatVersion: 2,
  summary: { columns: [{ path: 'Name' }, { expr: 'sum(CreditLimit)' }] },
} as unknown as TmReportDocument;

/** The stored report. */
const REPORT: TmJsonObject = {
  id: 5,
  title1: 'Credit by customer',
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
    related: { 'core.User': [{ id: 1, name1: 'Ahmad' }] },
    extras: { shares: [{ id, grants: [] }], permissions: [{ id, refused }] },
  } as unknown as TmJsonObject;
}

describe('the report studio', () => {
  let rig: TmEntityRig;

  // The studio's deferred blocks load once, so a test that waits for one does not time its cold load.
  beforeAll(async () => {
    await Promise.all([import('./tm-studio-definition'), import('./tm-studio-item-editor'), import('./tm-studio-checks'), import('./tm-studio-preview')]);
  }, 60_000);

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
    // The checks load once the browser is idle; they wire Preview's run.
    await tmSettleUntil(() => document.querySelector('tm-studio-checks') !== null, 'the checks load');
    // The header's action bar holds Save in create mode, and the studio's Preview in both.
    await tmSettleUntil(() => document.querySelector('[data-tm-action="studio.preview"]') !== null, 'the action bar loads');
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

  /** Presses Save, in the compact header's action bar. */
  async function save(): Promise<void> {
    await press('.save');
  }

  /** Presses Cancel, in the compact header's action bar. */
  async function cancel(): Promise<void> {
    await press('.cancel');
  }

  /**
   * Presses the host's action whose id ends with a suffix, in the compact header's action bar.
   *
   * @param suffix - The suffix, such as `.save`.
   */
  async function press(suffix: string): Promise<void> {
    const bar = (await (await page()).getActionBar())!;
    const id = (await bar.getButtonIds()).find((candidate) => candidate.endsWith(suffix))!;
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
      return read({ ...entity, id: 9, title1: 'Credit' });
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

  // The studio opens once before the first test, with its own long limit, so every chunk behind the page (the panel,
  // the preview, the checks, and the details page's action bar) is loaded: the tests' waits are for what the page
  // draws, and must not also time a cold load.
  beforeAll(async () => {
    const size = [window.innerWidth, window.innerHeight] as const;
    // From md, the preview shows beside the panel.
    await browser.viewport(1280, 900);
    await start();
    await TestBed.inject(Router).navigateByUrl('/17/reports/5/studio');
    await vi.waitFor(
      () => {
        TestBed.tick();
        const drawn = ['tm-studio-definition tm-segmented', 'tm-studio-preview', 'tm-studio-checks', '[data-tm-action="studio.preview"]'];
        expect(drawn.filter((selector) => document.querySelector(selector) === null)).toEqual([]);
      },
      { timeout: 50_000 },
    );
    TestBed.resetTestingModule();
    await browser.viewport(...size);
  }, 60_000);

  beforeEach(async () => {
    // The viewport before the test, restored after it.
    const viewport: [number, number] = [window.innerWidth, window.innerHeight];
    // From md, the panel and the preview sit side by side.
    await browser.viewport(1280, 900);
    // Runs once the app is gone, after every hook that follows the test.
    return () => browser.viewport(...viewport);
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

    it("draws the problems badge first in the title row's end slot, packed before the actions, with no top row from md", async () => {
      await start();
      await open('/17/reports/new?root=acme.Customer');
      // The new report's empty definition has a problem.
      await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the check answers');

      const end = document.querySelector('.tm-page-header__title-row > .tm-page-header__end')!;
      const badge = end.querySelector('.tm-studio-checks__badge')!;
      const save = end.querySelector('[data-tm-action="details.save"]')!;
      expect(badge).not.toBeNull();
      // The badge leads the slot, before every action.
      expect(badge.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(document.querySelector('tm-report-studio .tm-studio-checks__badge, .tm-report-studio__top')).toBeNull();
    });

    it('shows Preview and Share with the record before the checks load, and Preview then runs the report', async () => {
      // The browser never idles, so the checks never load.
      const idle = vi.spyOn(window, 'requestIdleCallback').mockImplementation(() => 0);
      try {
        await start();
        await TestBed.inject(Router).navigateByUrl('/17/reports/5/studio');
        await tmSettleUntil(() => document.querySelector('[data-tm-action="studio.share"]') !== null, 'Share shows');
        expect(document.querySelector('[data-tm-action="studio.preview"]')).not.toBeNull();
        expect(document.querySelector('tm-studio-checks')).toBeNull();

        const runs = calls('reports/run').length;
        await press('studio.preview');
        await tmSettleUntil(() => calls('reports/run').length > runs, 'Preview runs the report');
      } finally {
        idle.mockRestore();
      }
    });

    it('loads the checks at the first edit in a browser that is never idle, which then validates and previews', async () => {
      const idle = vi.spyOn(window, 'requestIdleCallback').mockImplementation(() => 0);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        rig.api.respond('queryex/discover', () => ({ diagnostics: [], parameters: [], paths: [], usesAggregation: false }));
        await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.Customer');
        await tmSettleUntil(() => document.querySelector('tm-studio-definition tm-segmented') !== null, 'the definition loads');
        await tmSettle();
        // Opening the studio on a root is no edit.
        expect(document.querySelector('tm-studio-checks')).toBeNull();

        const harness = await studio();
        await harness.addField('Name', 'Columns');
        await tmSettleUntil(() => document.querySelector('tm-studio-checks') !== null, 'the checks load at the edit');
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs on its own');
        await (await harness.getFilter())!.setValue('CreditLimit > 5');
        await tmSettleUntil(() => calls('queryex/discover').length > 0, 'the expression is checked');

        // A definition with a problem says so.
        await harness.removeTerm('columns', 0);
        await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the problem shows');
      } finally {
        vi.useRealTimers();
        idle.mockRestore();
      }
    });

    it("preselects the query's root when the address gains it in place, and asks before a new one clears the terms", async () => {
      await start();
      // From a report's page, then the create page with no root: the studio stays as the address gains one.
      await TestBed.inject(Router).navigateByUrl('/17/reports/5');
      await tmSettleUntil(() => document.querySelector('tm-report-host') !== null, "the report's page loads");
      const harness = await open('/17/reports/new');
      // The Root select shows its placeholder.
      expect(await harness.getRoot()).toBe('Choose what the report reads');

      await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.Customer');
      await tmSettle();
      expect(await harness.getRoot()).toBe('Customers');
      expect(await (await page()).getBadges()).not.toContain('Unsaved changes');

      // Another root in place, over a term: the author confirms the change first.
      await harness.addField('Name', 'Columns');
      await tmSettle();
      await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.CustomerContact');
      await tmSettle();
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Change');
      await tmSettle();
      expect([await harness.getRoot(), await harness.getTerms('columns')]).toEqual(['Customer contact · Customers', []]);
    });

    it('focuses the Root select when the query names no root', async () => {
      await start();
      await open('/17/reports/new');
      await tmSettleUntil(() => document.activeElement?.closest('.tm-report-studio__root') !== null && document.activeElement !== null, 'the Root select takes focus');
      expect(document.activeElement?.closest('.tm-report-studio__root')).not.toBeNull();
    });

    it("preselects the query's root once the Root select comes to list it after the studio opens", async () => {
      // The user may create reports and read customer contacts, but not yet customers: the query's root is not listed.
      const grants = [
        { resource: 'core.Report', action: 'Read', hasFilter: false, hasDirectGrant: true },
        { resource: 'core.Report', action: 'Save', hasFilter: false, hasDirectGrant: true },
        { resource: 'acme.CustomerContact', action: 'Read', hasFilter: false, hasDirectGrant: true },
      ];
      await start({}, { access: { isSystem: false, securables: grants } });
      const harness = await open('/17/reports/new?root=acme.Customer');
      expect(await harness.getRootOptions()).not.toContain('Customers');
      expect(await harness.getRoot()).toBe('Choose what the report reads');

      // The grant arrives: the root the address named is preselected, as the page's starting point.
      const docs = rig.docs;
      await rig.move({
        ...docs,
        me: { ...docs.me!, access: { ...docs.me!.access, tag: 'A2', securables: [...grants, { resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] } },
      });
      await tmSettle();
      expect(await harness.getRoot()).toBe('Customers');
      expect(await (await page()).getBadges()).not.toContain('Unsaved changes');
    });

    it('focuses the Root select when a restored draft has no root', async () => {
      await start();
      const harness = await open('/17/reports/new');
      const drafts = TestBed.inject(TmDrafts);
      // A create's draft is the details page's own, under the new record's key.
      const key = drafts.key(17, 'core.Report', 'new');
      await harness.switchKind('Summary');
      await tmSettleUntil(() => drafts.load(key) !== undefined, 'the draft is written');
      const draft = drafts.load(key) as TmJson;

      TestBed.resetTestingModule();
      await start();
      TestBed.inject(TmDrafts).save(key, draft);
      const restored = await open('/17/reports/new');
      await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('restored') === true, 'the draft resumes');
      expect(await (await page()).getNotice()).toBe('Your unsaved changes were restored.');
      expect([await restored.getKind(), await restored.getRoot()]).toEqual(['Summary', 'Choose what the report reads']);
      await tmSettleUntil(() => document.activeElement?.closest('.tm-report-studio__root') != null, 'the Root select takes focus');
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

    it('says why, with Try again, in the place of a panel whose code does not load, once the recovery reload declined it', async () => {
      // A recovery that declines, recording what it was asked.
      const reload = vi.fn(() => false);
      await start({}, { deferBlocks: DeferBlockBehavior.Manual, providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
      for (const [width, url] of [[1280, '/17/reports/new?root=acme.Customer'], [600, '/17/reports/5/studio']] as const) {
        reload.mockClear();
        await browser.viewport(width, 900);
        await TestBed.inject(Router).navigateByUrl(url);
        await tmSettleUntil(() => document.querySelector('.tm-report-studio__definition') !== null, 'the studio shows');
        if (width === 600) {
          document.querySelector<HTMLElement>('.tm-report-studio__top input[type="radio"]:not(:checked)')!.click();
          await tmSettleUntil(() => document.querySelector('.tm-report-studio__preview') !== null, 'the preview shows');
        }
        // Below md one panel shows at a time; the checks' block, first, has no place in the page to say anything in.
        const panels = width === 600 ? ['.tm-report-studio__preview'] : ['.tm-report-studio__definition', '.tm-report-studio__preview'];
        const blocks = (await rig.router.fixture.getDeferBlocks()).slice(-panels.length);
        for (const block of blocks) {
          await block.render(DeferBlockState.Error);
        }
        await tmSettleUntil(() => document.querySelectorAll('tm-studio-chunk-error tm-route-error').length === panels.length, 'the views show');
        for (const panel of panels) {
          const view = document.querySelector(`${panel} tm-studio-chunk-error tm-route-error`);
          expect(view?.textContent).toContain('Check your connection, then try again.');
          expect(view?.querySelector('button')?.textContent?.trim()).toBe('Try again');
        }
        expect(reload.mock.calls).toEqual(panels.map(() => [expect.any(Error), 'lazy']));
      }
    });

    it("says over the panels that the checks, the parameters and the preview did not load, with Try again", async () => {
      const reload = vi.fn(() => false);
      await start({}, { deferBlocks: DeferBlockBehavior.Manual, providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
      await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.Customer');
      await tmSettleUntil(() => document.querySelector('.tm-report-studio__definition') !== null, 'the studio shows');
      // The checks' block is the studio's first.
      const [checks] = (await rig.router.fixture.getDeferBlocks()).slice(-3);
      await checks!.render(DeferBlockState.Error);
      await tmSettleUntil(() => document.querySelector('tm-studio-chunk-error tm-route-error') !== null, 'the view shows');

      const view = document.querySelector('tm-report-studio > tm-studio-chunk-error');
      expect(view?.textContent).toContain("The checks, the parameters and the preview didn't load");
      // The view's words come from a key, which must not show as the element's tooltip.
      expect(view?.hasAttribute('title')).toBe(false);
      expect(view?.textContent).toContain('Check your connection, then try again.');
      expect(reload).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 'lazy');
      // With unsaved work, which the lost checks no longer declare themselves, Try again keeps the page and says why.
      const studioElement = rig.router.fixture.debugElement.query((node) => (node.nativeNode as Element).localName === 'tm-report-studio');
      studioElement.injector.get(ɵTM_DETAILS_CONTEXT).update((model) => ({ ...(model as TmJsonObject), title1: 'Customers' }));
      await tmSettle();
      const show = vi.spyOn(TestBed.inject(TmToasts), 'show');
      const again = view!.querySelector('button')!;
      expect(again.textContent?.trim()).toBe('Try again');
      again.click();
      expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: expect.stringMatching(/^This needs a reload, which could lose unsaved work\./) }));
    });

    it('inserts its definition and its preview with nothing in them laid out, so each lands whole at its first update pass', async () => {
      // The blocks render by hand, as a cold load renders them once their chunks land: a block whose chunk is
      // already loaded renders inside the pass that creates it.
      await start({}, { deferBlocks: DeferBlockBehavior.Manual });
      await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.Customer');
      await tmSettleUntil(() => document.querySelector('.tm-report-studio__definition') !== null, 'the studio shows');
      const blocks = await rig.router.fixture.getDeferBlocks();
      // Each deferred block inserts its view's element before the update pass that binds it, and in a browser a frame
      // may paint between the two: nothing in the element may be laid out at its insertion.
      const laidOut = (view: Element): number => [...view.querySelectorAll('*')].filter((node) => node.getClientRects().length > 0).length;
      const inserted: { name: string; laidOut: number }[] = [];
      const record = (node: Node): void => {
        if (node instanceof HTMLElement && /^tm-studio-(?:definition|preview)$/.test(node.localName) && node.isConnected) {
          inserted.push({ name: node.localName, laidOut: laidOut(node) });
        }
      };
      const insertBefore = Node.prototype.insertBefore;
      const appendChild = Node.prototype.appendChild;
      const inserts = vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function <T extends Node>(this: Node, node: T, child: Node | null): T {
        const result = insertBefore.call(this, node, child) as T;
        record(node);
        return result;
      });
      const appends = vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function <T extends Node>(this: Node, node: T): T {
        const result = appendChild.call(this, node) as T;
        record(node);
        return result;
      });
      try {
        for (const block of blocks) {
          await block.render(DeferBlockState.Complete);
        }
      } finally {
        inserts.mockRestore();
        appends.mockRestore();
      }

      expect(inserted.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
        { name: 'tm-studio-definition', laidOut: 0 },
        { name: 'tm-studio-preview', laidOut: 0 },
      ]);
      // Each block's render runs one update pass: that pass alone binds what shows the definition's sections and the
      // preview's toolbar, every section named, none left hidden.
      const unnamed = (): number => document.querySelectorAll('tm-studio-definition .tm-studio-definition__section:not([aria-labelledby])').length;
      expect(document.querySelector('tm-studio-definition [data-section="general"]')!.getClientRects().length).toBe(1);
      expect(document.querySelector('tm-studio-preview [role="toolbar"]')!.getClientRects().length).toBe(1);
      expect(unnamed()).toBe(0);

      // Every report type's own sections are named too.
      await tmSettle();
      const harness = await studio();
      for (const kind of ['Summary', 'Pivot', 'Chart']) {
        await harness.switchKind(kind);
        await tmSettle();
        expect(await harness.getKind()).toBe(kind);
        expect(unnamed()).toBe(0);
      }
    });

    it('gives the split the rest of its region, down to its end', async () => {
      // The theme's tokens, so the studio's column has its gap: without it it is none, and an extra item after the
      // split would take nothing from it.
      onTestFinished(tmUseTokens());
      await start();
      await open('/17/reports/new?root=acme.Customer');
      const studio = document.querySelector<HTMLElement>('tm-report-studio')!;
      // The studio fills the page's body region, which the test app, run without the app's page styles, leaves with no
      // height: the studio takes one of its own here.
      studio.style.blockSize = '600px';
      await tmSettle();
      const split = studio.querySelector('.tm-report-studio__split')!;
      expect(tmGapOf(studio, 'block')).toBe(8);
      expect(studio.getBoundingClientRect().height).toBe(600);
      expect(tmEndInset(split, studio, 'block')).toBeCloseTo(0, 1);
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
      await tmSettle();
      // A field added to a list gives the focus back to its row.
      expect(document.activeElement?.closest('tm-path-picker [role="treeitem"]')?.getAttribute('data-key')).toBe('CreditLimit');
      await harness.addField('Name', 'Filter');
      await tmSettle();

      expect(await harness.getTermTexts('columns')).toEqual(['startOfMonth(local(CreatedAt))', 'sum(CreditLimit)']);
      expect(await (await harness.getFilter())!.getValue()).toContain('Name');
      // A field inserted into the filter leaves the focus in its editor, the field selected.
      const filter = document.querySelector<HTMLTextAreaElement>('tm-studio-definition [data-section="filter"] textarea')!;
      expect(document.activeElement).toBe(filter);
      expect(filter.value.slice(filter.selectionStart, filter.selectionEnd)).toBe('Name');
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
      const harness = await open('/17/reports/new?root=test.Center');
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
      expect(written(calls('reports/save')[0]!)).toEqual({ formatVersion: 2, summary: { columns: [{ path: 'Name' }] } });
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
      // Each switch is reported with its kinds in lower case, as every report event spells them.
      expect(telemetry('tm.studio.kind-switched')).toEqual([
        { from: 'list', to: 'summary' },
        { from: 'summary', to: 'pivot' },
        { from: 'pivot', to: 'list' },
        { from: 'list', to: 'summary' },
        { from: 'summary', to: 'pivot' },
      ]);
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
      await tmSettleUntil(() => document.querySelector('[data-tm-action="studio.share"]') !== null, 'Share shows');
      await tmSettle();
      const landed = await studio();

      expect(written(calls('reports/save')[0]!)).toEqual({ formatVersion: 2, summary: { columns: [{ expr: 'sum(CreditLimit)' }] } });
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
      const harness = await open('/17/reports/new?root=test.Center');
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
      await save();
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
        formatVersion: 2,
        chart: { type: 'column', dimensions: [{ path: 'CustomerType' }], measure: { expr: 'sum(CreditLimit)' } },
      });
    });

    it("opens the edit page in edit mode under the reports page's crumb, returns to it after Save, and Cancel goes back to the report's page", async () => {
      await start();
      rig.api.respond('reports/save', () => read({ title: 'Saved' }));
      const harness = await open('/17/reports/5/studio');
      const details = await page();
      expect([await details.getMode(), await details.getCrumb(), await details.getCrumbHref()]).toEqual(['edit', 'Reports', '/17/reports']);
      expect(await harness.getTermTexts('columns')).toEqual(['Name', 'sum(CreditLimit)']);

      await harness.removeTerm('columns', 0);
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      await tmSettle();
      expect(await details.getMode()).toBe('edit');

      await harness.removeTerm('columns', 0);
      await cancel();
      await tmSettleUntil(() => document.querySelector('tm-confirm-content') !== null, 'the question opens');
      await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Discard changes');
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/5', "the report's page opens");
      expect(calls('reports/save')).toHaveLength(1);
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

      await save();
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
        expect(await (await harness.getShare())!.getDisabledReason()).toContain(reason);
      });
    }

    it('shows Share with Preview before the record lands, disabled until it is ready', async () => {
      await start();
      // The record's read waits, so the studio starts with no record.
      const reads: ((value: TmJsonObject) => void)[] = [];
      rig.api.respond('reports/get', () => new Promise<TmJsonObject>((resolve) => reads.push(resolve)));
      await TestBed.inject(Router).navigateByUrl('/17/reports/5/studio');
      await tmSettleUntil(() => document.querySelector('[data-tm-action="studio.share"]') !== null && reads.length > 0, 'Share shows');
      const disabled = (): boolean => {
        const share = document.querySelector('[data-tm-action="studio.share"]')!;
        return share.matches(':disabled') || share.getAttribute('aria-disabled') === 'true';
      };
      const order = (): (string | null)[] =>
        [...document.querySelectorAll('.tm-page-header__end [data-tm-action]')].map((action) => action.getAttribute('data-tm-action'));
      expect(order()).toEqual(expect.arrayContaining(['studio.preview', 'studio.share']));
      expect(disabled()).toBe(true);

      // The record lands: Share stays after Preview, now enabled, with Save and Cancel before them.
      reads[0]!(read());
      await tmSettleUntil(() => !disabled(), 'Share is enabled');
      expect(order().filter((id) => id !== 'details.refresh')).toEqual(['details.save', 'details.cancel', 'studio.preview', 'studio.share']);
    });

    it("opens the share dialog from the edit page's Share, once in the page's action bar, which the record's refusals disable with their reason", async () => {
      await start();
      const harness = await open('/17/reports/5/studio');
      expect(document.querySelectorAll('[data-tm-action="studio.share"]').length).toBe(1);
      expect(document.querySelector('tm-report-studio [data-tm-action="studio.share"], .tm-report-studio__share')).toBeNull();
      await harness.share();
      await tmSettleUntil(() => document.querySelector('tm-share-dialog-body') !== null, 'the dialog opens');
      expect(await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmShareDialogHarness)).toBeTruthy();

      TestBed.resetTestingModule();
      await start({ 'action:share': 'outside-filter', 'action:publish': 'outside-filter' });
      const refused = await open('/17/reports/5/studio');
      expect(await refused.hasShare()).toBe(true);
      const share = (await refused.getShare())!;
      expect(await share.getDisabledReason()).toContain("doesn't cover this record");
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
      await tmSettleUntil(() => document.querySelector('tm-details-notice')?.textContent?.includes('restored') === true, 'the draft resumes');
      expect(await (await page()).getNotice()).toBe('Your unsaved changes were restored.');
      expect(telemetry('tm.studio.draft-restored').length > 0).toBe(true);
    });

    it("shows a report the user may not edit read-only, with Save a copy, and its preview", async () => {
      await start({ save: 'outside-filter' });
      const harness = await open('/17/reports/5/studio');

      expect(await harness.getNotice()).toContain('You can view this report. Save a copy to change it.');
      expect(await harness.getCopyHref()).toBe('/17/reports/new?clone=5');
      expect(document.querySelector('tm-report-studio [inert]')).toBeNull();
      expect(await (await page()).getMode()).toBe('view');
      await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');
    });

    /** The parameter the read-only documents hold, with every member its card can show for a date. */
    const SINCE = { key: 'Since', type: 'Date', default: 'today()', label1: 'Since when', display: 'date', format: { dateStyle: 'long' } };

    /** A stored definition of each report type, with every section, option and format filled in. */
    const FULL: Readonly<Record<string, object>> = {
      List: {
        parameters: [SINCE],
        filter: 'CreatedAt > @Since',
        list: { columns: [{ path: 'Name', label1: 'Customer' }, { path: 'CreditLimit', display: 'number', format: { decimals: 1 } }], orderBy: [{ term: 0, desc: true }, { expr: 'Code' }], top: 50 },
      },
      Summary: {
        parameters: [SINCE],
        filter: 'CreatedAt > @Since',
        summary: { columns: [{ path: 'Name', label1: 'Customer' }, { expr: 'sum(CreditLimit)' }], having: 'sum(CreditLimit) > 0', orderBy: [{ term: 1 }], top: 20, totals: true },
        drillColumns: ['Name', 'CreditLimit'],
      },
      Pivot: {
        pivot: { rows: [{ path: 'Name', order: 'desc', attributes: [{ path: 'Code' }] }], columns: [], measures: [{ expr: 'sum(CreditLimit)' }], rowTotals: true, columnTotals: true },
        drillColumns: ['Name'],
      },
      Chart: {
        chart: {
          type: 'column',
          dimensions: [{ path: 'Name' }],
          measure: { expr: 'sum(CreditLimit)' },
          orderBy: 'measure',
          order: 'desc',
          options: { legend: 'top', stack: 'stacked', markers: true, labels: true, palette: 'diverging', min: 0, max: 100, thresholds: [{ value: 10, tone: 'warning' }] },
        },
      },
    };

    /**
     * Opens the studio on a full definition the user may not edit.
     *
     * @param kind - The report type.
     * @returns The studio's harness.
     */
    async function readOnly(kind: string, options: TmEntityRigOptions = {}): Promise<TmReportStudioHarness> {
      await start({}, options);
      rig.api.respond('reports/get', () => read({ kind, definitionJson: JSON.stringify({ formatVersion: 2, ...FULL[kind] }) }, { save: 'outside-filter' }));
      rig.api.respond('queryex/discover', () => ({
        diagnostics: [],
        parameters: [{ name: 'Since', sites: [], type: 'Date', conflicts: [] }],
        paths: [],
        usesAggregation: kind !== 'List',
      }));
      const harness = await open('/17/reports/5/studio');
      if ('parameters' in FULL[kind]!) {
        await tmSettleUntil(() => document.querySelector('.tm-studio-parameters__card') !== null, 'the parameter shows');
      }
      return harness;
    }

    /** The panel's controls that can still take an edit, or that a drag can start from, by what they say. */
    function live(): string[] {
      const panel = document.querySelector('.tm-report-studio__panel')!;
      const says = (element: Element): string =>
        `${element.tagName.toLowerCase()} ${element.getAttribute('aria-label') ?? element.closest('[aria-label], tm-form-field')?.textContent?.trim().slice(0, 40) ?? ''}`;
      const typed = [...panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type="checkbox"], [type="radio"]), textarea')].filter((input) => !input.readOnly && !input.disabled && !input.matches('tm-path-picker input'));
      const chosen = [...panel.querySelectorAll('.tm-select__trigger, [role="switch"], [role="radiogroup"]')].filter((control) => control.getAttribute('aria-readonly') !== 'true');
      const dragged = [...panel.querySelectorAll('[draggable="true"], .tm-reorder-list__handle, [aria-multiselectable="true"]')];
      // The buttons that change nothing: a column's rail, a term, and the open item's Done.
      const pressed = [...panel.querySelectorAll<HTMLButtonElement>('button')].filter((button) => !button.disabled && !button.matches('[aria-expanded], .tm-studio-item-editor__done, tm-path-picker button'));
      return [...typed, ...chosen, ...dragged, ...pressed].map(says);
    }

    /**
     * The text the user would copy from an element, as a selection of all of it gives.
     *
     * @param element - The element.
     * @returns The text.
     */
    function copied(element: Element): string {
      // While a text box has the focus, the browser reads the selection inside it.
      (document.activeElement as HTMLElement | null)?.blur();
      const selection = window.getSelection()!;
      selection.selectAllChildren(element);
      const text = selection.toString().trim();
      selection.removeAllRanges();
      return text;
    }

    for (const kind of Object.keys(FULL)) {
      it(`keeps the panel of a ${kind.toLowerCase()} the user may not edit within reach, with no control that takes an edit`, async () => {
        const harness = await readOnly(kind);
        const list = ({ List: 'columns', Summary: 'columns', Pivot: 'rows', Chart: 'dimensions' } as const)[kind]!;
        await harness.openTerm(list, 0);
        await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item opens');
        await tmSettle();

        expect(live()).toEqual([]);
        expect(document.querySelector('.tm-studio-terms__sum, .tm-studio-terms__empty, .tm-studio-definition__drill')).toBeNull();
        // Each control still takes the keyboard's focus.
        const reached = [...document.querySelectorAll<HTMLElement>('.tm-report-studio__panel :is(input:not([type="radio"]), textarea, .tm-select__trigger)')].filter((control) => control.checkVisibility());
        for (const control of reached) {
          control.focus();
          expect(document.activeElement).toBe(control);
        }
        expect(reached.length).toBeGreaterThan(5);
        expect(calls('reports/save')).toEqual([]);
        expect(await (await page()).getBadges()).not.toContain('Unsaved changes');
      });
    }

    it('shows the parameters of a report the user may not edit, and its preview, in a browser that is never idle', async () => {
      const idle = vi.spyOn(window, 'requestIdleCallback').mockImplementation(() => 0);
      try {
        await readOnly('Summary');
        expect(document.querySelector('.tm-studio-parameters__card')!.textContent).toContain('@Since');
        await tmSettleUntil(() => calls('reports/run').length > 0, 'the preview runs on its own');
      } finally {
        idle.mockRestore();
      }
    });

    it('says how to add a parameter only to a user who can, without waiting for the checks, whose landing then moves nothing', async () => {
      const hint = (): string | undefined => document.querySelector('[data-section="parameters"] .tm-studio-definition__hint')?.textContent?.trim();
      await readOnly('Chart');
      expect(document.querySelector('[data-section="parameters"]')).not.toBeNull();
      expect(hint()).toBeUndefined();
      TestBed.resetTestingModule();

      // The checks wait for a browser that is never idle, and the hint does not wait for them.
      const idle = vi.spyOn(window, 'requestIdleCallback').mockImplementation(() => 0);
      try {
        await start();
        await TestBed.inject(Router).navigateByUrl('/17/reports/new?root=acme.Customer');
        await tmSettleUntil(() => document.querySelector('tm-studio-definition tm-segmented') !== null, 'the definition loads');
        await tmSettle();
        expect([document.querySelector('tm-studio-checks'), hint()]).toEqual([null, 'Write @Name in the filter or an expression to add a parameter.']);
      } finally {
        idle.mockRestore();
      }
    });

    it("tells assistive technology and the clipboard a read-only report's terms, expressions, parameters and settings", async () => {
      const harness = await readOnly('Summary');
      // A term is named by what it is, since nothing in it can be edited.
      const terms = [...document.querySelectorAll('tm-studio-terms[data-list="columns"] .tm-studio-terms__open')];
      const names = terms.map((term) =>
        term
          .getAttribute('aria-labelledby')!
          .split(' ')
          .map((id) => document.getElementById(id)!.textContent!.trim())
          .join(' '),
      );
      expect(names[0]).toBe('Customer Name');
      expect(names[1]).toContain('sum(CreditLimit)');
      expect(copied(terms[1]!)).toContain('sum(CreditLimit)');

      // The expressions, the parameter's card and the settings, as their controls hold them.
      expect(await (await harness.getFilter())!.getValue()).toBe('CreatedAt > @Since');
      expect(await (await harness.getHaving())!.getValue()).toBe('sum(CreditLimit) > 0');
      expect(await (await harness.getParameterDefault('Since')).getValue()).toBe('today()');
      expect(await (await harness.getParameterDisplay('Since'))!.getTriggerText()).toBe('Date');
      const order = document.querySelector('[data-order="0"] .tm-select__trigger')!;
      // The browser copies nothing out of a scrolling box without height, which the test page's leftover room can leave these two.
      for (const box of ['.tm-details__band--hatch', '.tm-report-studio__definition']) {
        Object.assign(document.querySelector<HTMLElement>(box)!.style, { flex: 'none', blockSize: '400px' });
      }
      expect(copied(order)).toBe('sum(CreditLimit)');
      const drill = document.querySelector<HTMLTextAreaElement>('[data-section="drillColumns"] textarea')!;
      expect(drill.value).toBe('Name\nAcme_Customer_CreditLimit');
      expect(document.querySelector('.tm-report-studio__panel')!.closest('[inert]')).toBeNull();
    });

    for (const language of ['en', 'ar'] as const) {
      it(`meets the accessibility rules on a report the user may not edit, ${language === 'en' ? 'left to right' : 'right to left'}`, async () => {
        onTestFinished(tmUseTokens());
        const harness = await readOnly('Chart', { language });
        tmUseTheme('light');
        await harness.openTerm('dimensions', 0);
        await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item opens');
        await tmSettle();
        expect(document.documentElement.dir).toBe(language === 'en' ? 'ltr' : 'rtl');
        expect(await tmAxeViolations(document.querySelector('.tm-report-studio__panel')!, 'light')).toEqual([]);
      });
    }

    it('starts no drag and opens no Add to menu on a report the user may not edit', async () => {
      const harness = await readOnly('List');
      const frame = document.querySelector('tm-studio-terms[data-list="columns"] .tm-reorder-list__frame')!;
      drop(frame, dragField('Code'));
      await tmSettle();
      const field = await (await harness.getPicker())!.getNode('Code');
      await field.click();
      await field.press('Enter');
      await tmSettle();
      expect([await harness.getTerms('columns'), document.querySelector('.tm-menu__panel')]).toEqual([['Customer', 'Acme_Customer_CreditLimit'], null]);
    });

    it('offers no copy to a user who may not create reports', async () => {
      await start(
        {},
        {
          access: {
            isSystem: false,
            securables: [
              { resource: 'core.Report', action: 'Read', hasFilter: false, hasDirectGrant: true },
              { resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true },
            ],
          },
        },
      );
      const harness = await open('/17/reports/5/studio');
      expect([await harness.getNotice(), await harness.getCopyHref()]).toEqual(['You can view this report.', null]);
      // Share keeps its place after Preview, disabled with the missing grant's reason, as a permission-disabled action does.
      const order = [...document.querySelectorAll('.tm-page-header__end [data-tm-action]')].map((action) => action.getAttribute('data-tm-action'));
      expect(order.filter((id) => id === 'studio.preview' || id === 'studio.share')).toEqual(['studio.preview', 'studio.share']);
      const share = (await harness.getShare())!;
      expect(await share.getDisabledReason()).toContain('Needs');
    });

    it('keeps Share in its place, disabled with its reason, for an editor who may neither share nor publish', async () => {
      await start(
        {},
        {
          access: {
            isSystem: false,
            securables: [
              { resource: 'core.Report', action: 'Read', hasFilter: false, hasDirectGrant: true },
              { resource: 'core.Report', action: 'Save', hasFilter: false, hasDirectGrant: true },
              { resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true },
            ],
          },
        },
      );
      // The record's read waits, so Share shows before it lands.
      const reads: ((value: TmJsonObject) => void)[] = [];
      rig.api.respond('reports/get', () => new Promise<TmJsonObject>((resolve) => reads.push(resolve)));
      await TestBed.inject(Router).navigateByUrl('/17/reports/5/studio');
      await tmSettleUntil(() => document.querySelector('[data-tm-action="studio.share"]') !== null && reads.length > 0, 'Share shows');
      const share = (): Element => document.querySelector('[data-tm-action="studio.share"]')!;
      const before = share();
      expect(before.getAttribute('aria-disabled') === 'true' || before.matches(':disabled')).toBe(true);

      // The record lands: the same Share stays after Preview, disabled with the missing grant's reason.
      reads[0]!(read());
      await tmSettleUntil(() => document.querySelector('tm-studio-definition tm-segmented') !== null, 'the definition loads');
      await tmSettle();
      const harness = await studio();
      expect(share()).toBe(before);
      const order = [...document.querySelectorAll('.tm-page-header__end [data-tm-action]')].map((action) => action.getAttribute('data-tm-action'));
      expect(order.filter((id) => id !== 'details.refresh')).toEqual(['details.save', 'details.cancel', 'studio.preview', 'studio.share']);
      const button = (await harness.getShare())!;
      expect(await button.getDisabledReason()).toContain('Needs');

      // A refresh reads the record again; while it does, Share keeps its reason, the same element.
      // The share dialog's quiet refresh is such a read; the record's context starts one here.
      const studioElement = rig.router.fixture.debugElement.query((node) => (node.nativeNode as Element).localName === 'tm-report-studio');
      studioElement.injector.get(ɵTM_DETAILS_CONTEXT).refresh({ quiet: true });
      await tmSettleUntil(() => reads.length === 2, 'the record is read again');
      // The harness waits for the read to settle, so the DOM is read directly: the reason is the button's description.
      const described = (share().getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '');
      expect([share() === before, share().getAttribute('aria-disabled'), described.some((text) => text.includes('Needs'))]).toEqual([true, 'true', true]);
      reads[1]!(read());
      await tmSettle();
      expect(share()).toBe(before);
    });
  });

  describe('validation and the preview', () => {
    /** The bodies `queryex/discover` received, oldest first. */
    let checked: TmJsonObject[];

    /**
     * Scripts `queryex/discover` to answer each check from its body.
     *
     * @param answer - The answer's diagnostics and parameters for a body; none by default.
     */
    function discovers(answer: (body: TmJsonObject) => Partial<Record<'diagnostics' | 'parameters', readonly TmJsonObject[]>> = () => ({})): void {
      checked = [];
      rig.api.respond('queryex/discover', (call: TmFakeApiCall) => {
        const body = call.body as TmJsonObject;
        checked.push(body);
        return { diagnostics: [], parameters: [], paths: [], usesAggregation: body['aggregate'] === true, ...answer(body) };
      });
    }

    /**
     * A 422 whose items point into the definition.
     *
     * @param errors - The items.
     * @returns The error.
     */
    function invalid(errors: readonly TmJsonObject[]): TmApiError {
      return new TmApiError({ kind: 'validation', status: 422, code: 'validation', problem: { code: 'validation', status: 422, instance: 't', errors } });
    }

    /**
     * The problems list's items, closing it after.
     *
     * @param harness - The studio.
     * @returns The items' labels, by group.
     */
    async function problems(harness: TmReportStudioHarness): Promise<string[]> {
      const menu = await harness.openProblems();
      const labels = await menu.getItemLabels();
      await (await menu.host()).sendKeys(TestKey.ESCAPE);
      await tmSettleUntil(() => document.querySelector('.tm-menu__panel') === null, 'the list closes');
      return labels;
    }

    /**
     * Types a value into an input, as the user's last keystroke leaves it.
     *
     * @param input - The input.
     * @param value - The value.
     */
    function type(input: HTMLInputElement, value: string): void {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('blur'));
    }

    /** The open item's Decimals input. */
    function decimals(): HTMLInputElement {
      return document.querySelector<HTMLInputElement>('tm-studio-item-editor [data-field="decimals"] input')!;
    }

    /**
     * Lets the auto-preview's pause pass on the test's timers, then counts the runs.
     *
     * @returns The runs so far.
     */
    async function paused(): Promise<number> {
      await vi.advanceTimersByTimeAsync(600);
      await tmSettle();
      return calls('reports/run').length;
    }

    /**
     * The document a run sent.
     *
     * @param call - The run's call.
     * @returns The document.
     */
    function ran(call: TmFakeApiCall): TmReportDocument {
      return (call.body as { readonly inline: { readonly document: TmReportDocument } }).inline.document;
    }

    /**
     * A run that answers only by stopping when it is aborted.
     *
     * @param call - The run's call.
     * @returns The never-fulfilled answer.
     */
    function aborted(call: TmFakeApiCall): Promise<never> {
      return new Promise((_, reject) =>
        (call.options as { readonly signal: AbortSignal }).signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
      );
    }

    /** The preview's column headers as shown, read without waiting for a run in flight. */
    function shownHeaders(): string[] {
      return [...document.querySelectorAll('tm-studio-preview [role="columnheader"]')].map((header) => header.textContent?.trim() ?? '');
    }

    it("checks every expression in one draft, maps a pivot measure's QX4010 to its term, and sends a totalled summary's measures as measures", async () => {
      await start();
      discovers((body) => {
        // The second measure cannot be rolled up.
        const measures = typeof body['measures'] === 'string' ? body['measures'] : '';
        const second = measures.indexOf(', ') + 2;
        return { diagnostics: second > 1 ? [{ clause: 'measures', start: second, length: measures.length - second, code: 'QX4010', arguments: { construct: 'avg' } }] : [] };
      });
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Pivot');
      await harness.addField('Name', 'Rows');
      await harness.addField('CreditLimit', 'Measures (sum)');
      await harness.addField('CreditLimit', 'Measures (sum)');
      await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the check answers');

      expect(checked.at(-1)).toEqual({ root: 'acme.Customer', select: 'Name', measures: 'sum(CreditLimit), sum(CreditLimit)', aggregate: true });
      expect([await harness.getProblemCount(), await harness.getSectionProblems('measures'), await harness.getSectionProblems('rows')]).toEqual(['1 problem', '1 problem', null]);
      const [label] = await problems(harness);
      expect(label).toBe('QX4010');

      // The list's item opens the second measure's editor and focuses its expression.
      await (await harness.openProblems()).clickItem(label!);
      await tmSettleUntil(() => document.activeElement?.closest('tm-studio-item-editor') !== null && document.activeElement !== document.body, 'the measure takes focus');
      const expanded = [...document.querySelectorAll('tm-studio-terms[data-list="measures"] .tm-studio-terms__open')].map((button) => button.getAttribute('aria-expanded'));
      expect(expanded).toEqual(['false', 'true']);

      // A summary's aggregates are measures only while it shows totals.
      await harness.switchKind('Summary');
      await harness.addField('Name', 'Columns');
      await harness.addField('CreditLimit', 'Columns (sum)');
      await tmSettleUntil(() => checked.at(-1)?.['select'] === 'Name, sum(CreditLimit)', 'the summary is checked');
      await (await harness.getSwitch('Show totals row'))!.toggle();
      await tmSettleUntil(() => checked.at(-1)?.['measures'] === 'sum(CreditLimit)', 'the totals are checked');
      expect(checked.at(-1)).toEqual({ root: 'acme.Customer', select: 'Name', measures: 'sum(CreditLimit)', aggregate: true });
    });

    it("maps a run's 422 by pointer to the filter's span, a term, a parameter card and General, and a save's to its section", async () => {
      await start();
      discovers();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await (await harness.getFilter())!.setValue('Name = @Who');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') !== null, 'the card shows');
      const label = document.querySelector<HTMLInputElement>('[data-parameter="who"] input[tminput]')!;
      label.value = 'Who';
      label.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();
      rig.api.respond('reports/run', () =>
        Promise.reject(
          invalid([
            { code: 'QX2001', path: 'inline.document', message: 'Unknown name.', arguments: { pointer: '/filter', start: 0, length: 4 } },
            { code: 'Report.UnknownPath', path: 'inline.document', message: 'No such field.', arguments: { pointer: '/list/columns/0/path', path: 'Name' } },
            { code: 'Report.ArgumentInvalid', path: 'inline.document', message: 'Not a value.', arguments: { pointer: '/parameters/0/default' } },
            { code: 'Report.KindMismatch', path: 'inline.document', message: 'Wrong kind.', arguments: { pointer: '/formatVersion' } },
          ]),
        ),
      );
      await harness.refresh();
      await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the run is refused');

      expect(await harness.getProblemCount()).toBe('4 problems');
      expect(await problems(harness)).toEqual(['Wrong kind.', 'Not a value.', 'Unknown name.', 'No such field.']);
      expect([await harness.getSectionProblems('filter'), await harness.getSectionProblems('columns'), await harness.getSectionProblems('parameters')]).toEqual([
        '1 problem',
        '1 problem',
        '1 problem',
      ]);
      // The filter's item selects its span.
      await (await harness.openProblems()).clickItem('Unknown name.');
      const filter = (await harness.getFilter())!;
      await tmSettleUntil(() => document.activeElement?.closest('[data-section="filter"]') !== null && document.activeElement !== document.body, 'the filter takes focus');
      expect(await filter.getSelection()).toEqual([0, 4]);
      // The card's item focuses its Default.
      await (await harness.openProblems()).clickItem('Not a value.');
      await tmSettleUntil(() => document.activeElement?.closest('[data-parameter="who"] [data-field="default"]') !== null, 'the card takes focus');

      // A query edit leaves the run's problems behind; a save's 422 on the definition lands in the list by its pointer.
      rig.api.respond('reports/save', () =>
        Promise.reject(invalid([{ code: 'Report.TermCount', path: 'entities[0].definitionJson', message: 'Too many columns.', arguments: { pointer: '/list/columns', count: 101, min: 1, max: 100 } }])),
      );
      await harness.addField('Code', 'Columns');
      await tmSettle();
      expect(await harness.getProblemCount()).toBeNull();
      await save();
      await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the save is refused');
      expect([await harness.getProblemCount(), await harness.getSectionProblems('columns')]).toEqual(['1 problem', '1 problem']);
      expect(await problems(harness)).toEqual(['Too many columns.']);
      // The definition's next edit clears it; a return to the query that ran brings the run's back.
      await harness.addField('CreditLimit', 'Columns');
      await tmSettle();
      expect(await harness.getProblemCount()).toBeNull();
      await harness.removeTerm('columns', 2);
      await harness.removeTerm('columns', 1);
      await tmSettle();
      expect(await harness.getProblemCount()).toBe('4 problems');
    });

    it('cards each parameter in order of appearance with its inferred type, a pick when the uses leave it open, and pre-filled displays', async () => {
      await start();
      discovers((body) => {
        // A picked type comes back as the check's own.
        const picked = ((body['parameters'] ?? []) as readonly TmJsonObject[]).find((parameter) => parameter['name'] === 'Limit');
        const limit: TmJsonObject = { name: 'Limit', sites: [], conflicts: [] };
        return {
          parameters: [
            { name: 'Kind', sites: [], type: 'String', conflicts: [], comparedWith: ['CustomerType'] },
            picked === undefined ? limit : { ...limit, type: picked['type'] ?? null },
          ],
        };
      });
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await (await harness.getFilter())!.setValue('CustomerType = @Kind and CreditLimit > @Limit');
      await tmSettleUntil(() => document.querySelectorAll('.tm-studio-parameters__card').length === 2, 'the cards show');
      expect(await harness.getParameters()).toEqual(['@Kind', '@Limit']);

      await tmSettleUntil(() => document.querySelector('[data-parameter="limit"] tm-select[data-field="type"]') !== null, 'the check answers');
      // The enum comparison proposes its labels, as a stored display.
      await tmSettleUntil(() => document.querySelector('[data-parameter="kind"] [data-field="display"]') !== null, 'the display shows');
      expect([await harness.getParameterType('Kind'), await (await harness.getParameterDisplay('Kind'))!.getTriggerText()]).toEqual(['Text', 'Labels']);
      expect(await harness.isParameterTypePicked('Limit')).toBe(true);

      // A picked type is sent with every check, and stays a pick.
      await harness.pickParameterType('Limit', 'Number');
      await tmSettleUntil(() => JSON.stringify(checked.at(-1)?.['parameters']) === JSON.stringify([{ name: 'Limit', type: 'Numeric' }]), 'the type is sent');
      await tmSettle();
      expect([await harness.isParameterTypePicked('Limit'), await harness.getParameterType('Limit')]).toEqual([true, 'Number']);

      // A default of a whole year proposes the integer display, ungrouped.
      await (await harness.getParameterDefault('Limit')).setValue('year(today())');
      await tmSettle();
      expect(await (await harness.getParameterDisplay('Limit'))!.getTriggerText()).toBe('Integer');

      savesAs9();
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect(written(calls('reports/save')[0]!).parameters).toEqual([
        { key: 'Kind', display: 'enum', format: { enum: 'acme.CustomerType' } },
        { key: 'Limit', type: 'Numeric', default: 'year(today())', display: 'integer', format: { grouping: false } },
      ]);
    });

    it("writes each content language's title, description and labels under its own slot's member", async () => {
      await start({}, { languages: 2 });
      discovers();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Summary');
      await harness.addField('CustomerType', 'Columns');
      await harness.addField('Name', 'Columns (count)');
      await (await harness.getFilter())!.setValue('Name = @Who');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') !== null, 'the card shows');

      // --- General: a title and a description per language, each under its member ---
      const general = (member: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`[data-section="general"] [data-member="${member}"]`)!;
      for (const member of ['title1', 'title2', 'description1', 'description2']) {
        type(general(member), `The ${member}`);
      }
      expect(document.querySelectorAll('[data-section="general"] [data-member^="title"], [data-section="general"] [data-member^="description"]')).toHaveLength(4);

      // --- A parameter's label, an item's label and a table's label, per language ---
      const card = document.querySelectorAll<HTMLInputElement>('[data-parameter="who"] tm-form-field:not([data-field]) input[tminput]');
      type(card[0]!, 'Who');
      type(card[1]!, 'من');
      await harness.openTerm('columns', 0);
      await tmSettleUntil(() => document.querySelector('tm-studio-item-editor') !== null, 'the item editor loads');
      const item = (await harness.getItem())!;
      await (await item.getSelect('enumName'))!.selectOption('A table of labels');
      await item.clickButton('Add a label');
      await tmSettle();
      const labels = document.querySelectorAll<HTMLInputElement>('tm-studio-item-editor > tm-form-field:not([data-field]) input[tminput]');
      type(labels[0]!, 'Type');
      await tmSettle();
      type(labels[1]!, 'النوع');
      await tmSettle();
      const cells = (): NodeListOf<HTMLInputElement> => document.querySelectorAll<HTMLInputElement>('.tm-studio-item-editor__choices tbody input');
      for (const [index, text] of ['Retail', 'Shops', 'متاجر'].entries()) {
        type(cells()[index]!, text);
        await tmSettle();
      }

      savesAs9();
      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      const call = calls('reports/save')[0]!;
      expect((call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]).toMatchObject({
        title1: 'The title1',
        title2: 'The title2',
        description1: 'The description1',
        description2: 'The description2',
      });
      const document_ = written(call);
      expect(document_.parameters).toEqual([{ key: 'Who', label1: 'Who', label2: 'من' }]);
      expect(document_.summary?.columns[0]).toMatchObject({
        path: 'CustomerType',
        label1: 'Type',
        label2: 'النوع',
        format: { choices: [{ value: 'Retail', label1: 'Shops', label2: 'متاجر' }] },
      });
    });

    it('re-renders a label edit with no request, and with Auto-preview off says when a cleared label or a query edit leaves the preview out of date', async () => {
      await start();
      discovers();
      runsCreditAndCode();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.setAutoPreview(false);
      await harness.addField('CreditLimit', 'Columns');
      await harness.addField('Code', 'Columns');
      await tmSettle();
      await refreshed(harness);
      const preview = (await harness.getPreview())!;
      const headers = await preview.getHeaders();

      await openItem(harness, 'columns', 0);
      const label = document.querySelector<HTMLInputElement>('tm-studio-item-editor input[tminput]')!;
      label.value = 'Credit';
      label.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();
      expect(await preview.getHeaders()).toEqual(['Credit', ...headers.slice(1)]);
      expect([calls('reports/run').length, await harness.getStale()]).toEqual([1, null]);

      // Cleared again, the result's own header shows, with no request.
      label.value = '';
      label.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();
      expect([await preview.getHeaders(), calls('reports/run').length, await harness.getStale()]).toEqual([headers, 1, null]);

      // A label the run had, once cleared, cannot be laid over the result: it is out of date.
      label.value = 'Credit';
      label.dispatchEvent(new Event('input', { bubbles: true }));
      await refreshed(harness);
      label.value = '';
      label.dispatchEvent(new Event('input', { bubbles: true }));
      await tmSettle();
      expect([calls('reports/run').length, await harness.getStale()]).toEqual([2, 'Preview is out of date']);
      await refreshed(harness);
      expect([await preview.getHeaders(), await harness.getStale()]).toEqual([headers, null]);

      await harness.removeTerm('columns', 1);
      await tmSettle();
      expect([calls('reports/run').length, await harness.getStale()]).toEqual([3, 'Preview is out of date']);
    });

    it('runs the preview 600 ms after a query edit while Auto-preview is on, never for a label, and stops a run an edit outdates', async () => {
      // The timers are the test's, still running with real time so rendering settles.
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        discovers();
        runsCreditAndCode();
        const harness = await open('/17/reports/new?root=acme.Customer');
        await harness.addField('CreditLimit', 'Columns');
        await tmSettle();
        expect(calls('reports/run')).toEqual([]);
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');
        expect(await harness.getStale()).toBeNull();

        // A label is laid over the result.
        await openItem(harness, 'columns', 0);
        const label = document.querySelector<HTMLInputElement>('tm-studio-item-editor input[tminput]')!;
        label.value = 'Credit';
        label.dispatchEvent(new Event('input', { bubbles: true }));
        await vi.advanceTimersByTimeAsync(600);
        await tmSettle();
        expect(calls('reports/run').length).toBe(1);

        // A run the next edit outdates stops.
        // The second run answers only by stopping when it is aborted.
        rig.api.respond(
          'reports/run',
          (call: TmFakeApiCall) =>
            new Promise((_, reject) =>
              (call.options as { readonly signal: AbortSignal }).signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
            ),
        );
        await harness.addField('Code', 'Columns');
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 2, 'the second run starts');
        const second = calls('reports/run')[1]!;
        // A harness waits for the run in flight to settle, so the removal is pressed directly.
        document.querySelectorAll<HTMLButtonElement>('tm-studio-terms[data-list="columns"] .tm-studio-terms__remove')[1]!.click();
        await tmSettle();
        expect((second.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
        expect(telemetry('tm.studio.preview').map(({ kind, outcome }) => ({ kind, outcome }))).toEqual([
          { kind: 'list', outcome: 'ok' },
          { kind: 'list', outcome: 'cancelled' },
        ]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("shows an order expression's problems from the shared check, and F8 selects them", async () => {
      await start();
      discovers((body) => ({
        diagnostics: typeof body['orderBy'] === 'string' ? [{ clause: 'orderBy', start: 0, length: 3, code: 'Query.PathNotReachable', arguments: { path: 'Nme' } }] : [],
      }));
      const harness = await open('/17/reports/new?root=acme.Customer');
      [...document.querySelectorAll<HTMLButtonElement>('[data-section="orderBy"] button')].find((button) => button.textContent?.trim() === 'Add an order')!.click();
      await tmSettle();
      const editor = (await harness.getOrderEditor(0))!;
      await editor.setValue('Nme + 1');
      await tmSettleUntil(() => checked.some((body) => body['orderBy'] === 'Nme + 1'), 'the order is checked');
      await tmSettleUntil(() => document.querySelector('[data-section="orderBy"] .tm-studio-definition__count') !== null, 'the check answers');
      expect(await editor.isInvalid()).toBe(true);
      expect(await editor.getStatusText()).toContain('Query.PathNotReachable');
      expect(await harness.getSectionProblems('orderBy')).toBe('1 problem');
      await editor.press(TestKey.F8);
      expect(await editor.getSelection()).toEqual([0, 3]);
    });
    it('runs the preview again, Auto-preview on, once a cleared label or format member, or a display that drops one, leaves it stale', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        discovers();
        runsCreditAndCode();
        const harness = await open('/17/reports/new?root=acme.Customer');
        await harness.addField('CreditLimit', 'Columns');
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');
        const preview = (await harness.getPreview())!;
        const [header] = await preview.getHeaders();

        // --- A label is laid over the result; cleared before a run, the result's own header shows again ---
        const item = await openItem(harness, 'columns', 0);
        const label = document.querySelector<HTMLInputElement>('tm-studio-item-editor input[tminput]')!;
        type(label, 'Credit');
        expect([await paused(), (await preview.getHeaders())[0]]).toEqual([1, 'Credit']);
        type(label, '');
        expect([await paused(), (await preview.getHeaders())[0]]).toEqual([1, header]);

        // --- A label the run had, cleared: the result's own may differ, so it runs ---
        type(label, 'Credit');
        await refreshed(harness);
        type(label, '');
        expect(await paused()).toBe(3);
        expect([ran(calls('reports/run')[2]!).list?.columns, await harness.getStale()]).toEqual([[{ path: 'CreditLimit' }], null]);

        // --- A format member the run had, cleared ---
        type(decimals(), '0');
        expect(await paused()).toBe(3);
        await refreshed(harness);
        type(decimals(), '');
        expect(await paused()).toBe(5);

        // --- A display that takes no decimals drops the member the run had ---
        type(decimals(), '1');
        await refreshed(harness);
        await (await item.getSelect('display'))!.selectOption('Integer');
        expect(await paused()).toBe(7);
        expect(ran(calls('reports/run')[6]!).list?.columns).toEqual([{ path: 'CreditLimit', display: 'integer' }]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('runs the preview again, Auto-preview on, once a cleared expansion leaves it stale', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        discovers();
        // The runs answer only by stopping when the next one aborts them.
        rig.api.respond('reports/run', (call: TmFakeApiCall) => aborted(call));
        const harness = await open('/17/reports/new?root=acme.Customer');
        await harness.switchKind('Pivot');
        await harness.addField('Name', 'Rows');
        await harness.addField('CreditLimit', 'Measures (sum)');
        await openItem(harness, 'rows', 0);
        await (await (await harness.getItem())!.getSwitch('expand'))!.toggle();
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');
        expect(ran(calls('reports/run')[0]!).pivot?.rows).toEqual([{ path: 'Name', expand: false }]);

        // A harness waits for the run in flight to settle, so the switch is pressed directly.
        document.querySelector<HTMLInputElement>('tm-studio-item-editor [data-field="expand"] input')!.click();
        expect(await paused()).toBe(2);
        expect(ran(calls('reports/run')[1]!).pivot?.rows).toEqual([{ path: 'Name' }]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('re-renders a chart option and a chart type with the same dimensions with no request, Auto-preview on', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        discovers();
        rig.api.respond('reports/run', () =>
          tmReportResultFixture('Chart', {
            root: 'acme.Customer',
            columns: [{ path: 'CustomerType' }, { role: 'Measure', type: 'Numeric', expression: 'sum(CreditLimit)', scale: 2 }],
            rows: [['Retail', '100.00']],
          }),
        );
        const harness = await open('/17/reports/new?root=acme.Customer');
        await harness.switchKind('Chart');
        await harness.addField('CustomerType', 'Dimensions');
        await harness.addField('CreditLimit', 'Measure (sum)');
        await vi.advanceTimersByTimeAsync(600);
        await tmSettleUntil(() => calls('reports/run').length === 1, 'the preview runs');

        await (await harness.getSwitch('Markers'))!.toggle();
        expect(await paused()).toBe(1);
        const chartType = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(
          new HarnessPredicate(TmSelectHarness, { ancestor: '[data-section="chartType"]' }),
        );
        await chartType.selectOption('Bar');
        expect(await paused()).toBe(1);
        expect(await harness.getStale()).toBeNull();
        // A pie takes the one dimension too.
        await chartType.selectOption('Pie');
        expect(await paused()).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it('keeps the overlay over the held result while a run of an edited query loads, and lays the new one once it lands', async () => {
      await start();
      discovers();
      runsCreditAndCode();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.setAutoPreview(false);
      await harness.addField('CreditLimit', 'Columns');
      await harness.addField('Code', 'Columns');
      await refreshed(harness);
      const [first] = await (await harness.getPreview())!.getHeaders();
      await openItem(harness, 'columns', 1);
      type(document.querySelector<HTMLInputElement>('tm-studio-item-editor input[tminput]')!, 'Ident');
      await tmSettle();
      expect(shownHeaders()).toEqual([first, 'Ident']);

      // The next run answers when the test says.
      let land: (result: TmJsonObject) => void = () => undefined;
      rig.api.respond('reports/run', () => new Promise((resolve) => (land = resolve)));
      await harness.removeTerm('columns', 0);
      await tmSettle();
      // A harness waits for the run in flight to settle, so Refresh is pressed directly.
      document.querySelector<HTMLButtonElement>('tm-studio-preview button')!.click();
      await tmSettleUntil(() => calls('reports/run').length === 2, 'the second run starts');
      expect(shownHeaders()).toEqual([first, 'Ident']);

      land(tmReportResultFixture('List', { root: 'acme.Customer', columns: [{ path: 'Code' }], rows: [['Acme']] }) as unknown as TmJsonObject);
      await tmSettleUntil(() => shownHeaders().length === 1, 'the second run lands');
      expect(shownHeaders()).toEqual(['Ident']);
    });

    it('holds the auto-preview back while a problem stands, and runs once none is left', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await start();
        discovers((body) => ({
          diagnostics: JSON.stringify(body['filters'] ?? []).includes('Nme') ? [{ clause: 'filters[0]', start: 0, length: 3, code: 'QX2001', arguments: {} }] : [],
        }));
        runsCreditAndCode();
        const harness = await open('/17/reports/new?root=acme.Customer');
        // A rule's problem: no column yet. Then the draft's, which stands once a column is added.
        await (await harness.getFilter())!.setValue('Nme = 1');
        await tmSettleUntil(() => checked.some((body) => JSON.stringify(body['filters'] ?? []).includes('Nme')), 'the filter is checked');
        expect(await paused()).toBe(0);
        await harness.addField('CreditLimit', 'Columns');
        await tmSettleUntil(() => document.querySelector('[data-section="filter"] .tm-studio-definition__count') !== null, 'the check answers');
        expect(await paused()).toBe(0);
        await vi.advanceTimersByTimeAsync(1_200);
        expect([calls('reports/run'), await harness.getStale()]).toEqual([[], null]);

        await (await harness.getFilter())!.setValue('Code = 1');
        await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') === null, 'the check passes');
        expect(await paused()).toBe(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps a vanished parameter's settings for the session, unsaved, and hands them to the edit studio a create's save opens", async () => {
      await start();
      discovers();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      const filter = (await harness.getFilter())!;
      await filter.setValue('Name = @Who');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') !== null, 'the card shows');
      type(document.querySelector<HTMLInputElement>('[data-parameter="who"] input[tminput]')!, 'Person');
      await tmSettle();

      // Gone, then back: the settings return with the name.
      await filter.setValue('');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') === null, 'the card goes');
      await filter.setValue('Name = @Who');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') !== null, 'the card returns');
      expect(document.querySelector<HTMLInputElement>('[data-parameter="who"] input[tminput]')!.value).toBe('Person');

      // Gone at the save: not written, and the edit studio holds them.
      await filter.setValue('');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') === null, 'the card goes');
      savesAs9();
      await save();
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/reports/9/studio', 'the edit studio opens');
      expect(written(calls('reports/save')[0]!).parameters).toBeUndefined();
      await tmSettleUntil(() => document.querySelector('tm-studio-checks') !== null, 'the checks load');
      await (await (await studio()).getFilter())!.setValue('Name = @Who');
      await tmSettleUntil(() => document.querySelector('[data-parameter="who"]') !== null, 'the card returns');
      expect(document.querySelector<HTMLInputElement>('[data-parameter="who"] input[tminput]')!.value).toBe('Person');
    });

    it("drops a stored type and entity the parameter's uses now contradict", async () => {
      await start();
      discovers(() => ({ parameters: [{ name: 'Limit', sites: [], type: 'Numeric', conflicts: [], entity: 'acme.CustomerType' }] }));
      const stored = { ...DOCUMENT, filter: 'CreditLimit > @Limit', parameters: [{ key: 'Limit', type: 'String', entity: 'acme.Customer', label: 'Limit' }] };
      rig.api.respond('reports/get', () => read({ definitionJson: JSON.stringify(stored) }));
      rig.api.respond('reports/save', (call: TmFakeApiCall) => read((call.body as { readonly entities: readonly TmJsonObject[] }).entities[0]!));
      await open('/17/reports/5/studio');
      await tmSettleUntil(() => document.querySelector('[data-parameter="limit"]') !== null, 'the card shows');
      // The card shows the stored type, then the inferred one once the stored one goes.
      await tmSettleUntil(() => document.querySelector('[data-parameter="limit"] [data-field="type"]')?.textContent?.trim() === 'Number', 'the stored type goes');
      await tmSettle();

      await save();
      await tmSettleUntil(() => calls('reports/save').length === 1, 'the save goes');
      expect(written(calls('reports/save')[0]!).parameters).toEqual([{ key: 'Limit', label: 'Limit' }]);
    });

    it('registers the studio page context with its problems and visible data, and Preview in create mode', async () => {
      await start();
      discovers();
      runsCreditAndCode();
      await open('/17/reports/new?root=acme.Customer');
      const context = TestBed.inject(TmPageContexts).current()!;
      expect([context.kind, context.entity, context.routeTemplate]).toEqual(['studio', 'core.Report', '/:t/reports/new']);
      expect(context.state()).toEqual({ report: null, root: 'acme.Customer', reportKind: 'List', dirty: false, problems: 1 });
      expect(context.errors()).toEqual([expect.objectContaining({ source: 'validation', code: 'Report.TermCount', path: '/list/columns' })]);
      expect(context.visible?.()).toBeUndefined();

      // Preview runs the document as it stands, problems and all: the server is the validator.
      await press('studio.preview');
      await tmSettleUntil(() => calls('reports/run').length === 1 && context.visible?.() !== undefined, 'the preview runs');
      expect(context.visible!()!.columns.map(({ path }) => path)).toEqual(['CreditLimit', 'Code']);
    });

    it("focuses General's control, and the definition's first problem, from a save's errors", async () => {
      await start();
      discovers();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.addField('Name', 'Columns');
      await tmSettle();
      rig.api.respond('reports/save', () =>
        Promise.reject(
          invalid([
            { code: 'Unique', path: 'entities[0].title1', message: 'This title is taken.' },
            { code: 'Report.TermCount', path: 'entities[0].definitionJson', message: 'Too many columns.', arguments: { pointer: '/list/columns', count: 101, min: 1, max: 100 } },
          ]),
        ),
      );
      await save();
      await tmSettleUntil(() => document.querySelector('tm-details-summary') !== null, 'the save is refused');
      const summary = (await (await page()).getErrorSummary())!;
      const items = await summary.getItems();
      expect(await Promise.all(items.map((item) => item.isLink()))).toEqual([true, true]);

      await items[0]!.activate();
      await tmSettleUntil(() => document.activeElement?.closest('[data-member="title1"]') != null, 'the title takes focus');
      // The item collapses the list; opened again, the definition's item shows its first problem.
      await summary.toggle();
      await (await summary.getItems())[1]!.activate();
      await tmSettleUntil(() => document.activeElement?.closest('[data-section="columns"]') != null, 'the columns take focus');
    });

    it("focuses the fields from an empty chart measure's problem", async () => {
      await start();
      discovers();
      const harness = await open('/17/reports/new?root=acme.Customer');
      await harness.switchKind('Chart');
      await harness.addField('CustomerType', 'Dimensions');
      await tmSettleUntil(() => document.querySelector('.tm-studio-checks__badge') !== null, 'the problem shows');
      expect(await harness.getSectionProblems('measure')).toBe('1 problem');
      const [label] = await problems(harness);
      await (await harness.openProblems()).clickItem(label!);
      await tmSettleUntil(() => document.activeElement?.closest('.tm-report-studio__picker') != null, 'the fields take focus');
    });
  });
});
