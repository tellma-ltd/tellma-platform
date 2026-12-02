// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, input, type InputSignal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Router } from '@angular/router';
import {
  type TmDetailsDeclaration,
  TmEntities,
  type TmJsonObject,
  TmLocalization,
  TmPageActions,
  TmPageContexts,
  tmPage,
  type TmEntitiesChunk,
} from '@tellma/core';
import { TmDrafts } from '@tellma/core/drafts';
import { TmDetailsPageHarness, type TmFakeApiCall, tmTestEntities } from '@tellma/core-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { injectTmDetails } from './tm-details-context';
import { TmDetailsKit } from './tm-details-kit';
import { TmDetailsPage } from './tm-details-page';
import { type TmDetailsSource, tmEntitySource } from './tm-details-source';

// The page hatch on the routed details host over the recorded customer
// model: the hatch as the whole body region with the route's query as its
// inputs; its own page-context kind, current over the host's through edit
// mode, with the host's actions after its own; the compact header (no
// toolbar row and no pager, the header band, Inactive alone among the
// badges, the action bar's buttons in order, its menu in the host's order
// with the record's actions registered without a toolbar, its below-sm
// move, and Save and Cancel only in edit mode); a hatch that edits on its
// own route (no Edit, no edit mode, its drafts left alone) beside a source
// page over the same entity on another route that still edits; and a hatch
// that owns Refresh, whose action is the toolbar's Refresh, never a
// promoted button, and the compact bar's.

/** What the test hatch registers of its own, set before each test opens it. */
const setup = { refresh: false, extra: false };

/** A report-like page hatch: its own page context, its own actions, a header band, and a `root` input from the query. */
@Component({
  selector: 'tm-test-report-hatch',
  imports: [TmDetailsKit],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="tm-test-hatch">{{ details.entity()?.['name'] ?? '' }}|{{ root() ?? '' }}</p>
    <ng-template tmDetailsHeaderBand><span class="tm-test-band">Parameters</span></ng-template>
  `,
})
class TmTestReportHatch {
  /** The latest instance. */
  static latest: TmTestReportHatch | null = null;

  /** The query's `root`, which reaches the hatch as an input. */
  readonly root: InputSignal<string | undefined> = input<string>();

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** How many times its own Refresh ran its own work. */
  refreshed = 0;

  /** Registers its context and its actions. */
  constructor() {
    TmTestReportHatch.latest = this;
    inject(TmPageContexts).register({
      kind: 'report',
      routeTemplate: '/:t/customers/:id',
      title: computed(() => 'Report'),
      status: this.details.status,
      state: computed(() => ({ report: 5 })),
      errors: signal([]),
      actions: signal([]),
    });
    const actions = inject(TmPageActions);
    const viewing = computed(() => this.details.mode() === 'view');
    if (setup.refresh) {
      actions.register({
        id: 'report.refresh',
        labelKey: 'tm.details.refresh',
        icon: 'refresh-cw',
        group: 'primary',
        order: 25,
        enabled: viewing,
        invoke: () => {
          this.details.refresh();
          this.refreshed++;
          return Promise.resolve({ outcome: 'done' });
        },
      });
    }
    if (setup.extra) {
      for (const [name, order] of [
        ['export', 30],
        ['print', 40],
      ] as const) {
        actions.register({
          id: `report.${name}`,
          labelKey: `tm.testHatch.${name}`,
          ...(name === 'export' && { icon: 'copy' }),
          group: 'primary',
          order,
          enabled: viewing,
          invoke: () => Promise.resolve({ outcome: 'done' }),
        });
      }
    }
  }
}

/** A layout for the source page on another route: it only shows the record. */
@Component({
  selector: 'tm-test-studio-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-studio">{{ details.entity()?.['name'] ?? '' }}</p>`,
})
class TmTestStudioLayout {
  /** The latest instance. */
  static latest: TmTestStudioLayout | null = null;

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** Keeps itself for the test. */
  constructor() {
    TmTestStudioLayout.latest = this;
  }
}

/** A studio's page on another route: a source page over the same customer, as the report studio is. */
@Component({
  selector: 'tm-test-studio-page',
  imports: [TmDetailsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-details-page [source]="source" [layout]="layout" />`,
})
class TmTestStudioPage {
  /** The customer's id, from the route. */
  readonly id: InputSignal<string> = input.required<string>();

  /** The customer, read and written as its routed page does. */
  readonly source: TmDetailsSource<unknown> = tmEntitySource(
    inject(TmEntities).get('acme.Customer'),
    computed(() => Number(this.id())),
  ) as TmDetailsSource<unknown>;

  /** The layout. */
  readonly layout: typeof TmTestStudioLayout = TmTestStudioLayout;
}

/**
 * The recorded Entities chunk, with the customer's built-in actions and one
 * of its own with no arguments, Review, which the rig's declaration promotes.
 *
 * @returns The chunk.
 */
function reviewChunk(): TmEntitiesChunk {
  const { chunk } = tmTestEntities();
  return {
    ...chunk,
    entities: chunk.entities.map((entity) =>
      entity.name !== 'acme.Customer'
        ? entity
        : {
            ...entity,
            actions: [
              ...entity.actions.filter((candidate) => candidate.builtIn),
              {
                name: 'review',
                kind: 'entity',
                builtIn: false,
                action: null,
                labelKey: 'Acme_Customer_Action_Review',
                labelFallback: 'Review',
                mutation: true,
                idempotent: false,
                destructive: false,
                singleTarget: false,
                supportsFilter: false,
                result: 'own',
              },
            ],
          },
    ),
  };
}

/**
 * A customer as `customers/get` returns it.
 *
 * @param id - The customer's id.
 * @param active - Whether it is active.
 * @returns The result.
 */
function customer(id: number, active = true): TmJsonObject {
  return {
    entities: [
      {
        id,
        code: `C-00${id}`,
        name: `Customer ${id}`,
        customerType: 'Retail',
        creditLimit: '0',
        isActive: active,
        modifiedAt: '2026-11-20T08:00:00.0000000+00:00',
      },
    ],
    related: {},
    extras: { permissions: [] },
  };
}

describe("the details page's hatch", () => {
  let rig: TmEntityRig;
  /** The viewport before the test, restored after it. */
  let viewport: readonly [number, number];
  /** Whether customers read inactive. */
  let inactive: boolean;

  /**
   * Starts the app with the customer's details declared as the hatch.
   *
   * @param details - The hatch's declaration, beside its page.
   */
  async function start(details: Omit<TmDetailsDeclaration<'acme.Customer'>, 'page'>): Promise<void> {
    rig = await tmEntityRig({
      access: { isSystem: true },
      chunk: reviewChunk(),
      actions: [{ name: 'review', button: true }],
      customer: { details: { page: tmLoadTestPage, ...details } },
      pages: [tmPage('customer-studio/:id', { component: () => Promise.resolve(TmTestStudioPage), titleKey: 'Name' })],
    });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => customer((call.body as { readonly id: number }).id, !inactive));
    TestBed.inject(TmLocalization).ɵregisterStrings('testHatch', { export: 'Export', print: 'Print' });
  }

  /**
   * Opens a URL and waits for the hatch's record to land.
   *
   * @param url - The URL, such as `/17/customers/5`.
   * @param state - The navigation's state.
   * @returns The page's harness.
   */
  async function open(url: string, state?: Readonly<Record<string, unknown>>): Promise<TmDetailsPageHarness> {
    await TestBed.inject(Router).navigateByUrl(url, state && { state });
    await tmSettleUntil(() => TmTestReportHatch.latest?.details.status() === 'ready', 'the hatch lands');
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /** The reads of customers so far. */
  function reads(): number {
    return rig.api.calls().filter((call) => call.route === 'customers/get').length;
  }

  /**
   * Invokes a page action as the assistant does.
   *
   * @param id - The action's id.
   * @returns How it ended.
   */
  function invoke(id: string): ReturnType<TmPageActions['invoke']> {
    return TestBed.inject(TmPageActions).invoke(id, {}, 'assistant');
  }

  /** The routed page's context. */
  function current(): ReturnType<TmPageContexts['current']> {
    return TestBed.inject(TmPageContexts).current();
  }

  /**
   * Waits for the compact header's action bar to load its buttons.
   *
   * @param page - The page's harness.
   * @returns The bar's harness.
   */
  async function bar(page: TmDetailsPageHarness): Promise<NonNullable<Awaited<ReturnType<TmDetailsPageHarness['getActionBar']>>>> {
    await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null && document.querySelector('tm-details-actions') !== null, 'the bar and the actions load');
    return (await page.getActionBar())!;
  }

  beforeEach(async () => {
    TmTestReportHatch.latest = null;
    TmTestStudioLayout.latest = null;
    setup.refresh = false;
    setup.extra = false;
    inactive = false;
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestReportHatch));
    viewport = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
  });

  afterEach(async () => {
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    await browser.viewport(...viewport);
  });

  describe('as the body region', () => {
    it("renders the hatch as the whole band, in no card column, with the route's query as its inputs", async () => {
      await start({});
      await open('/17/customers/5?root=Lines');

      expect(document.querySelector('.tm-details__band--hatch .tm-details__hatch tm-test-report-hatch')).not.toBeNull();
      expect(document.querySelector('.tm-details__columns')).toBeNull();
      expect(document.querySelector('.tm-test-hatch')?.textContent).toBe('Customer 5|Lines');

      // A query that changes on the same record reaches the same hatch.
      const hatch = TmTestReportHatch.latest;
      await TestBed.inject(Router).navigateByUrl('/17/customers/5?root=Contacts');
      await tmSettle();
      expect([TmTestReportHatch.latest, hatch!.root()]).toEqual([hatch, 'Contacts']);
    });

    it("publishes the hatch's own kind over the host's, through edit mode, with the host's actions after its own", async () => {
      setup.extra = true;
      await start({});
      const page = await open('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");

      expect(current()?.kind).toBe('report');
      const ids = (): string[] => current()!.actions().map((action) => action.id);
      expect(ids()).toEqual(expect.arrayContaining(['report.export', 'details.edit', 'details.refresh', 'details.clone']));
      expect(TmTestReportHatch.latest!.details.actions().map((action) => action.id)).toEqual(ids());

      // Edit mode publishes the host's context again, in its own place: the hatch's stays current.
      await page.click('edit');
      await tmSettle();
      expect([TmTestReportHatch.latest!.details.mode(), current()?.kind]).toEqual(['edit', 'report']);
      await page.click('cancel');
      await tmSettle();
      expect([TmTestReportHatch.latest!.details.mode(), current()?.kind]).toEqual(['view', 'report']);
    });
  });

  describe('under the compact header', () => {
    it('has no toolbar row and no pager, and draws the hatch band below the title row', async () => {
      await start({ header: 'compact' });
      // A record opened from a search page builds no pager here.
      const page = await open('/17/customers/5', { tmFrom: '/17/customers', tmPage: 1 });
      await bar(page);

      expect(await page.hasToolbar()).toBe(false);
      expect(await page.getPager()).toBeNull();
      expect(document.querySelector('tm-details-pager')).toBeNull();
      expect(await page.getHeaderBand()).toBe('Parameters');
      expect(document.querySelector('.tm-page-header__title-row .tm-page-header__end tm-page-action-bar')).not.toBeNull();
    });

    it('shows Inactive among the badges, never Active', async () => {
      await start({ header: 'compact' });
      let page = await open('/17/customers/5');
      expect(await page.getBadges()).toEqual([]);

      inactive = true;
      page = await open('/17/customers/6');
      await tmSettleUntil(() => TmTestReportHatch.latest?.details.entity()?.['id'] === 6, 'customer 6 lands');
      expect(await page.getBadges()).toEqual(['Inactive']);
    });

    it("shows the primary actions in order, and the host's and the record's others in the menu, Delete last", async () => {
      setup.extra = true;
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);

      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export', 'report.print']);
      expect(await actionBar.getButtonNames()).toEqual(['Refresh', 'Export', 'Print']);

      // The record's actions register with no toolbar: the promoted one is in the menu, not on the bar.
      const menu = await actionBar.openMenu();
      const groups = await Promise.all((await menu.getGroups()).map((group) => group.getItemLabels()));
      expect(groups[0]!.slice(0, 4)).toEqual(['Edit', 'New', 'Clone', 'Deactivate']);
      expect(groups.flat()).toContain('Review');
      expect(groups.at(-1)!.at(-1)).toBe('Delete');
      expect(current()!.actions().find((action) => action.id === 'acme.customer.review')?.group).toBe('menu');
    });

    it('labels the buttons from md, and below sm keeps the first two and moves the rest to the top of the menu', async () => {
      setup.extra = true;
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      let actionBar = await bar(page);
      expect(document.querySelector('[data-tm-action="report.export"]')?.getAttribute('aria-label')).toBeNull();

      await browser.viewport(700, 900);
      await tmSettleUntil(() => document.querySelector('[data-tm-action="report.export"]')?.getAttribute('aria-label') === 'Export', 'the bar measures below md');
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export', 'report.print']);

      await browser.viewport(500, 900);
      await tmSettleUntil(() => document.querySelector('[data-tm-action="report.print"]') === null, 'the bar measures below sm');
      actionBar = (await page.getActionBar())!;
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export']);
      const menu = await actionBar.openMenu();
      const [first] = await menu.getGroups();
      expect(await first!.getItemLabels()).toEqual(['Print']);
    });

    it('shows Save and Cancel in edit mode only, and the record actions disabled meanwhile', async () => {
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh']);

      expect(await invoke('details.edit')).toEqual({ outcome: 'done' });
      await tmSettle();
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel', 'details.refresh']);
      expect(await (await actionBar.getButton('details.refresh'))!.isDisabled()).toBe(true);

      await (await actionBar.getButton('details.cancel'))!.click();
      await tmSettle();
      expect([TmTestReportHatch.latest!.details.mode(), await actionBar.getButtonIds()]).toEqual(['view', ['details.refresh']]);
    });

    it("shows a hatch's own Refresh in the host's place, which runs the hatch's work", async () => {
      setup.refresh = true;
      await start({ header: 'compact', refresh: 'page' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);
      const before = reads();

      expect(await actionBar.getButtonIds()).toEqual(['report.refresh']);
      await (await actionBar.getButton('report.refresh'))!.click();
      await tmSettleUntil(() => reads() === before + 1, 'the record is read again');
      expect(TmTestReportHatch.latest!.refreshed).toBe(1);
    });
  });

  describe("with edit: 'page'", () => {
    it('has no Edit and no edit mode, keeps can.edit, and leaves the record draft to its own route', async () => {
      await start({ edit: 'page' });
      const drafts = TestBed.inject(TmDrafts);
      const key = drafts.key(17, 'acme.Customer', 5);
      const draft = { v: 1, mode: 'edit', contract: 'studio', model: { id: 5, name: 'Draft' }, baseModifiedAt: null, tabs: {} };
      drafts.save(key, draft);
      const page = await open('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");

      expect(await page.getButton('edit')).toBeNull();
      expect(await invoke('details.edit')).toEqual({ outcome: 'refused', reason: 'not-found' });
      const details = TmTestReportHatch.latest!.details;
      details.edit();
      await tmSettle();
      expect([details.mode(), details.can.edit(), details.model()['name']]).toEqual(['view', true, 'Customer 5']);
      expect(drafts.load(key)).toEqual(draft);
    });

    it('still enters edit mode in a source page over the same entity on another route', async () => {
      await start({ edit: 'page' });
      await TestBed.inject(Router).navigateByUrl('/17/customer-studio/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);

      expect(await page.isEnabled('edit')).toBe(true);
      await page.click('edit');
      await tmSettle();
      expect([await page.getMode(), TmTestStudioLayout.latest!.details.mode()]).toEqual(['edit', 'edit']);
    });
  });

  describe("with refresh: 'page'", () => {
    it("registers no details.refresh, and the toolbar's Refresh runs the hatch's own, never a promoted button", async () => {
      setup.refresh = true;
      await start({ refresh: 'page' });
      const page = await open('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");
      const before = reads();

      expect(await invoke('details.refresh')).toEqual({ outcome: 'refused', reason: 'not-found' });
      expect(await page.getActionButton('report.refresh')).toBeNull();
      expect(document.querySelectorAll('.tm-details__refresh')).toHaveLength(1);

      await page.click('refresh');
      await tmSettleUntil(() => reads() === before + 1, 'the record is read again');
      expect(TmTestReportHatch.latest!.refreshed).toBe(1);

      // A refresh through the context alone re-reads the record and runs none of the hatch's work.
      TmTestReportHatch.latest!.details.refresh();
      await tmSettleUntil(() => reads() === before + 2, 'the record is read again');
      expect(TmTestReportHatch.latest!.refreshed).toBe(1);
    });
  });
});
