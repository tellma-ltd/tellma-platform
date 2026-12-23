// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, type InputSignal, signal } from '@angular/core';
import { DeferBlockBehavior, type DeferBlockFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { HarnessPredicate } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Router } from '@angular/router';
import {
  type TmDetailsDeclaration,
  TmEntities,
  type TmJsonObject,
  TmLocalization,
  TmPageActions,
  type TmPageContext,
  TmPageContexts,
  tmPage,
  type TmEntitiesChunk,
  TmUrls,
  ɵTmLeaveChecks,
} from '@tellma/core';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmButtonHarness, TmTooltipHarness } from '@tellma/core-ui-testing';
import { TmDrafts } from '@tellma/core/drafts';
import { TmDetailsPageHarness, type TmFakeApiCall, TmPageActionBarHarness, tmTestEntities } from '@tellma/core-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmPageRegistry, tmSettle, tmSettleUntil, TmTestPage, tmUnhandled } from '../../src/routes/tm-app.testing.util';
import { tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { injectTmDetails } from './tm-details-context';
import { ɵtmDetailsContextLoader } from './tm-details-controller';
import { TmDetailsKit } from './tm-details-kit';
import { TmDetailsPage } from './tm-details-page';
import { type TmDetailsSource, tmEntitySource } from './tm-details-source';
import { TmPageActionBar } from './tm-page-action-bar';

// The page hatch on the routed details host over the recorded customer
// model: the hatch as the whole body region with the route's query as its
// inputs; its own page-context kind, current over the host's as the
// context's code lands and through edit mode, with the host's actions after
// its own, and neither left registered once the page is left; the compact
// header (no toolbar row and no pager, the header band or none, Inactive
// alone among the badges, the action bar's buttons in order, its menu in
// the host's groups with the record's actions registered without a toolbar,
// its labels from md and its below-sm move, its places held before its code
// lands at each width and its offline fallback, from the start or after
// it drew, a refused icon-only
// button's name, Save and Cancel only in edit mode and Refresh only in view
// mode, a create layout's own actions held beside them, disabled, until its
// code registers them, focus after them, and Mod+S held from the browser in
// view mode); a
// hatch that edits on its own route (no Edit, no edit mode, its drafts left
// alone, its own Edit leading the compact menu, focus on the title after a
// create saves) beside a source page over the same entity on another route
// that still edits, and whose Cancel goes to the page it names; a hatch that owns Refresh, whose action is the toolbar's Refresh,
// never a promoted button, and the compact bar's; an aside a hatch cannot
// render; and the action bar on a page outside the details host, its
// trigger's place kept when it has no menu actions.

/** A deferred block's internals, which locate its anchor in the page. */
interface TmDeferBlockInternals {
  /** The block as the fixture holds it. */
  readonly block: { readonly lContainer: readonly unknown[] };
}

/** Angular's container header size (its `CONTAINER_HEADER_OFFSET`): a block's rendered view comes after it. */
const CONTAINER_HEADER_OFFSET = 10;

/** What the test hatch registers of its own, set before each test opens it. */
const setup = { refresh: false, extra: false, band: true, aside: false, edit: false, refused: false, menu: true };

/** A report-like page hatch: its own page context, its own actions, a header band, and a `root` input from the query. */
@Component({
  selector: 'tm-test-report-hatch',
  imports: [TmDetailsKit],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="tm-test-hatch">{{ details.entity()?.['name1'] ?? '' }}|{{ root() ?? '' }}</p>
    @if (band) {
      <ng-template tmDetailsHeaderBand><span class="tm-test-band">Parameters</span></ng-template>
    }
    @if (aside) {
      <tm-details-aside title="Related"><p>Related</p></tm-details-aside>
    }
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

  /** Whether it declares a header band. */
  protected readonly band = setup.band;

  /** Whether it renders an aside, which a hatch cannot. */
  protected readonly aside = setup.aside;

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
          ...(name === 'export' && setup.refused && { enabled: signal(false), disabledReason: signal('The report is read-only') }),
          invoke: () => Promise.resolve({ outcome: 'done' }),
        });
      }
    }
    // A page that edits on its own route offers its own Edit, a menu action.
    if (setup.edit) {
      actions.register({ id: 'report.edit', labelKey: 'tm.testHatch.edit', group: 'menu', order: 1, invoke: () => Promise.resolve({ outcome: 'done' }) });
    }
  }
}

/** A create layout that registers its own primary action, Preview, whose place its declaration asks the host to hold. */
@Component({
  selector: 'tm-test-create-hatch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-create">New</p>`,
})
class TmTestCreateHatch {
  /** How many times its own Preview ran. */
  static previewed = 0;

  /** Registers its Preview, enabled. */
  constructor() {
    inject(TmPageActions).register({
      id: 'report.preview',
      labelKey: 'tm.testHatch.preview',
      icon: 'refresh-cw',
      group: 'primary',
      order: 30,
      invoke: () => {
        TmTestCreateHatch.previewed++;
        return Promise.resolve({ outcome: 'done' });
      },
    });
  }
}

/** A layout for the source page on another route: it only shows the record. */
@Component({
  selector: 'tm-test-studio-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p class="tm-test-studio">{{ details.entity()?.['name1'] ?? '' }}</p>`,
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

/** The header the studio's hatch page asks for; a test that sets it puts it back. */
const hatchHeader = signal<'standard' | 'compact'>('standard');

/** A studio's page that renders its layout as a hatch, with a crumb back to the customer's own page, where Cancel goes too. */
@Component({
  selector: 'tm-test-studio-hatch-page',
  imports: [TmDetailsPage],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<tm-details-page [source]="source" [layout]="layout" hatch [header]="header()" [crumb]="crumb()" [cancelUrl]="crumb().url" />`,
})
class TmTestStudioHatchPage {
  /** The header the page asks for. */
  readonly header = hatchHeader.asReadonly();

  /** The customer's id, from the route. */
  readonly id: InputSignal<string> = input.required<string>();

  /** The customer, read and written as its routed page does. */
  readonly source: TmDetailsSource<unknown> = tmEntitySource(
    inject(TmEntities).get('acme.Customer'),
    computed(() => Number(this.id())),
  ) as TmDetailsSource<unknown>;

  /** The layout. */
  readonly layout: typeof TmTestStudioLayout = TmTestStudioLayout;

  /** The app's URLs. */
  readonly #urls = inject(TmUrls);

  /** The crumb: the customer's own page, labelled with its title. */
  readonly crumb = computed(() => ({ url: this.#urls.details('acme.Customer', Number(this.id())) }));
}

/** How many times the plain page's actions ran, by id. */
const ran: string[] = [];

/** Whether the plain page's Export, a toggle, is pressed. */
const exportPressed = signal(false);

/** A coded page outside the details host: its own header with the action bar over its own page context and actions, its menu ones unless the setup drops them. */
@Component({
  selector: 'tm-test-plain-page',
  imports: [TmPageActionBar, TmPageHeader],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tm-page-header>
      <h1 tmPageTitle>Aging</h1>
      <tm-page-action-bar tmPageHeaderEnd />
    </tm-page-header>
  `,
})
class TmTestPlainPage {
  /** Registers the page's context and its two primary and two menu actions. */
  constructor() {
    inject(TmPageContexts).register({
      kind: 'report',
      routeTemplate: '/:t/aging',
      title: computed(() => 'Aging'),
      status: signal('ready'),
      state: computed(() => ({})),
      errors: signal([]),
      actions: signal([]),
    });
    const actions = inject(TmPageActions);
    for (const [name, group, order] of [
      ['refresh', 'primary', 10],
      ['export', 'primary', 20],
      ['print', 'menu', 30],
      ['share', 'menu', 40],
    ] as const) {
      if (group === 'menu' && !setup.menu) {
        continue;
      }
      actions.register({
        id: `report.${name}`,
        labelKey: `tm.testHatch.${name}`,
        ...(name === 'refresh' && { icon: 'refresh-cw' }),
        ...(name === 'export' && { pressed: exportPressed }),
        group,
        order,
        enabled: signal(true),
        invoke: () => {
          ran.push(name);
          return Promise.resolve({ outcome: 'done' });
        },
      });
    }
  }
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
        name1: `Customer ${id}`,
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
   * @param deferBlocks - How the app's deferred blocks render; on their own when omitted.
   */
  async function start(details: Omit<TmDetailsDeclaration<'acme.Customer'>, 'page'>, deferBlocks?: DeferBlockBehavior): Promise<void> {
    rig = await tmEntityRig({
      deferBlocks,
      access: { isSystem: true },
      chunk: reviewChunk(),
      actions: [{ name: 'review', button: true }],
      customer: { details: { page: tmLoadTestPage, ...details } },
      pages: [
        tmPage('customer-studio/:id', { component: () => Promise.resolve(TmTestStudioPage), titleKey: 'Name' }),
        tmPage('customer-hatch/:id', { component: () => Promise.resolve(TmTestStudioHatchPage), titleKey: 'Name' }),
        tmPage('aging', { component: () => Promise.resolve(TmTestPlainPage), titleKey: 'Name' }),
      ],
    });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => customer((call.body as { readonly id: number }).id, !inactive));
    TestBed.inject(TmLocalization).ɵregisterStrings('testHatch', { edit: 'Edit report', export: 'Export', preview: 'Preview', print: 'Print', refresh: 'Refresh', share: 'Share' });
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
   * The tooltip a page action's button shows on hover.
   *
   * @param id - The action's id.
   * @returns The tooltip's text.
   */
  async function tooltip(id: string): Promise<string | null> {
    const loader = TestbedHarnessEnvironment.loader(rig.router.fixture);
    const host = await loader.getHarness(new HarnessPredicate(TmTooltipHarness, { selector: `[data-tm-action="${id}"]` }));
    await host.hover();
    await tmSettleUntil(() => document.querySelector('.tm-tooltip__panel') !== null, 'the tooltip shows');
    const text = await host.getTooltipText();
    await host.mouseAway();
    return text;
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

  /**
   * The deferred block of the compact header's action bar, as the router's
   * fixture holds it: the one whose anchor sits in the bar's element.
   *
   * @returns The block.
   */
  async function barBlock(): Promise<DeferBlockFixture> {
    const blocks: DeferBlockFixture[] = [];
    const collect = async (found: readonly DeferBlockFixture[]): Promise<void> => {
      for (const block of found) {
        blocks.push(block);
        // A block that renders nothing in its state (the bar's, which has no placeholder) holds no view past its
        // container's header, and so no blocks either. Angular's DeferBlockFixture.getDeferBlocks checks the
        // length with >= where it means >, and then reads that missing view; this guard can go once it reads >.
        if ((block as unknown as TmDeferBlockInternals).block.lContainer.length > CONTAINER_HEADER_OFFSET) {
          await collect(await block.getDeferBlocks());
        }
      }
    };
    await collect(await rig.router.fixture.getDeferBlocks());
    // The block's anchor comment is its container's native node.
    const found = blocks.filter((block) => ((block as unknown as TmDeferBlockInternals).block.lContainer[7] as Node).parentElement?.localName === 'tm-page-action-bar');
    expect(found).toHaveLength(1);
    return found[0]!;
  }

  beforeEach(async () => {
    TmTestReportHatch.latest = null;
    TmTestStudioLayout.latest = null;
    TmTestCreateHatch.previewed = 0;
    setup.refresh = false;
    setup.extra = false;
    setup.band = true;
    setup.aside = false;
    setup.edit = false;
    setup.refused = false;
    setup.menu = true;
    ran.length = 0;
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
    it("keeps the hatch's own kind current as the context's code lands, and leaves neither context registered", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const load = ɵtmDetailsContextLoader.load;
      let landed = false;
      // The chunk stays loaded for the whole page once any earlier test or spec file in it has opened a details
      // page, and a page then publishes the full context at once: forgotten, it waits for the held load here.
      ɵtmDetailsContextLoader.forget();
      ɵtmDetailsContextLoader.load = async () => {
        await held;
        const chunk = await load();
        landed = true;
        return chunk;
      };
      try {
        await start({});
        // Every routed context registered from here on, and whether it has ended.
        const registry = tmPageRegistry();
        const register = registry.ɵregister.bind(registry);
        const registered: { readonly context: TmPageContext; readonly previous: TmPageContext | undefined; ended: boolean }[] = [];
        vi.spyOn(registry, 'ɵregister').mockImplementation((context: TmPageContext, scope, destroyRef: DestroyRef, previous?: TmPageContext) => {
          const entry = { context, previous, ended: false };
          registered.push(entry);
          destroyRef.onDestroy(() => (entry.ended = true));
          register(context, scope, destroyRef, previous);
        });
        await open('/17/customers/5');
        expect([landed, current()?.kind]).toEqual([false, 'report']);

        // The full context takes the minimal one's place, under the hatch's.
        release();
        await tmSettleUntil(() => landed && current()!.actions().some((action) => action.id === 'details.edit'), "the context's code lands");
        await tmSettle();
        expect(current()?.kind).toBe('report');
        // Live: the route host's own, the hatch's, and the full context, registered in the place of the minimal one,
        // which ended. The order of the registrations is no promise (the hatch registers as it renders, whenever the
        // chunk lands); which context replaced which, and so the hatch's staying current, is.
        const live = registered.filter((entry) => !entry.ended);
        const ended = registered.filter((entry) => entry.ended);
        expect(live.map((entry) => entry.context.kind).sort()).toEqual(['details', 'details', 'report']);
        expect(ended.map((entry) => entry.context.kind)).toEqual(['details']);
        expect(live.filter((entry) => entry.previous === ended[0]!.context).map((entry) => entry.context.kind)).toEqual(['details']);

        // Leaving the page ends both.
        const left = [...registered];
        await TestBed.inject(Router).navigateByUrl('/17/aging');
        await tmSettleUntil(() => document.querySelector('tm-test-plain-page') !== null, 'the next page opens');
        expect(left.filter((entry) => !entry.ended).map((entry) => entry.context.kind)).toEqual([]);
      } finally {
        ɵtmDetailsContextLoader.load = load;
        release();
      }
    });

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

    it('refuses an aside in development, which a hatch lays out itself', async () => {
      setup.aside = true;
      await start({});
      // The error handler logs the refusal it is about to catch.
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      // The render throws: to the window as an unhandled error, or out of the wait that drives the render.
      const thrown: unknown[] = [];
      const unhandled = await tmUnhandled(async () => {
        try {
          await TestBed.inject(Router).navigateByUrl('/17/customers/5');
          await tmSettleUntil(() => TmTestReportHatch.latest !== null, 'the hatch renders');
          await tmSettle();
        } catch (error) {
          thrown.push(error);
        }
      });

      expect([...unhandled, ...thrown].map((error) => (error as Error).message)).toContain('A page hatch renders no tm-details-aside: lay the aside out in the hatch itself.');
      expect(document.querySelector('.tm-details__aside')).toBeNull();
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

    it('draws no band for a hatch that declares none', async () => {
      setup.band = false;
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      await bar(page);

      expect(await page.getHeaderBand()).toBeNull();
    });

    it("shows the primary actions in order, and the record's actions in the menu's groups, New as a link", async () => {
      setup.extra = true;
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);

      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export', 'report.print']);
      expect(await actionBar.getButtonNames()).toEqual(['Refresh', 'Export', 'Print']);

      // The record's actions register with no toolbar: the promoted one is in the menu, not on the bar.
      const menu = await actionBar.openMenu();
      const groups = await Promise.all((await menu.getGroups()).map((group) => group.getItemLabels()));
      expect(groups).toEqual([['Edit', 'New'], ['Clone', 'Deactivate'], ['Review'], ['Delete']]);
      expect(await menu.getLinkHref('New')).toContain(TestBed.inject(TmUrls).create('acme.Customer'));
      expect(current()!.actions().find((action) => action.id === 'acme.customer.review')?.group).toBe('menu');
    });

    it('labels the buttons from md, and below sm keeps the first two and moves the rest to the top of the menu', async () => {
      setup.extra = true;
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      let actionBar = await bar(page);
      /** Whether the export button shows its label. */
      const labelled = (): boolean => getComputedStyle(document.querySelector('[data-tm-action="report.export"] .tm-page-action-bar__label')!).display !== 'none';
      expect(labelled()).toBe(true);

      // Below md the header's container query hides the label, and a tooltip names the icon; the label-less Print keeps its own.
      await browser.viewport(700, 900);
      await tmSettleUntil(() => !labelled(), 'the header narrows below md');
      expect(getComputedStyle(document.querySelector('[data-tm-action="report.print"] .tm-page-action-bar__label')!).display).not.toBe('none');
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export', 'report.print']);
      expect(await actionBar.getButtonNames()).toEqual(['Refresh', 'Export', 'Print']);
      expect(await tooltip('report.export')).toContain('Export');

      await browser.viewport(500, 900);
      await tmSettleUntil(() => document.querySelector('[data-tm-action="report.print"]') === null, 'the bar measures below sm');
      actionBar = (await page.getActionBar())!;
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh', 'report.export']);
      const menu = await actionBar.openMenu();
      const [first] = await menu.getGroups();
      expect(await first!.getItemLabels()).toEqual(['Print']);
    });

    it('names a refused icon-only button below md, and says why it is refused', async () => {
      setup.extra = true;
      setup.refused = true;
      await browser.viewport(700, 900);
      await start({ header: 'compact' });
      const actionBar = await bar(await open('/17/customers/5'));

      expect(document.querySelector('[data-tm-action="report.export"]')!.getAttribute('aria-disabled')).toBe('true');
      expect(await tooltip('report.export')).toContain('Export');
      expect(await (await actionBar.getButton('report.export'))!.getDisabledReason()).toBe('The report is read-only');
    });

    it('shows Save and Cancel in edit mode only, and Refresh in view mode only', async () => {
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);
      expect(await actionBar.getButtonIds()).toEqual(['details.refresh']);

      expect(await invoke('details.edit')).toEqual({ outcome: 'done' });
      await tmSettle();
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel']);

      expect(await page.getMode()).toBe('edit');

      await (await actionBar.getButton('details.cancel'))!.click();
      await tmSettle();
      expect([TmTestReportHatch.latest!.details.mode(), await actionBar.getButtonIds(), await page.getMode()]).toEqual(['view', ['details.refresh'], 'view']);
      // Save and Cancel stay registered in view mode, disabled, for the assistant and Mod+S.
      expect(await invoke('details.save')).toEqual(expect.objectContaining({ outcome: 'refused' }));
    });

    it('moves focus to the More actions trigger after Save and after Cancel', async () => {
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);
      const more = (): Element | null => document.querySelector('.tm-page-action-bar__more');

      await invoke('details.edit');
      await tmSettle();
      await (await actionBar.getButton('details.cancel'))!.click();
      await tmSettleUntil(() => document.activeElement === more(), 'focus moves after Cancel');

      await invoke('details.edit');
      await tmSettle();
      await (await actionBar.getButton('details.save'))!.click();
      await tmSettleUntil(() => TmTestReportHatch.latest!.details.mode() === 'view' && document.activeElement === more(), 'focus moves after Save');
    });

    it("holds the create layout's own actions with Save and Cancel, disabled, until its code registers them", async () => {
      let load!: (layout: typeof TmTestCreateHatch) => void;
      const create = vi.fn(() => new Promise<typeof TmTestCreateHatch>((resolve) => (load = resolve)));
      await start({ header: 'compact', create, createActions: [{ id: 'report.preview', labelKey: 'tm.testHatch.preview', icon: 'refresh-cw', order: 30 }] });
      await TestBed.inject(Router).navigateByUrl('/17/customers/new');
      await tmSettleUntil(() => create.mock.calls.length > 0, 'the create layout loads');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      const actionBar = await bar(page);
      const preview = async (): Promise<[string | null, boolean]> => {
        const button = (await actionBar.getButton('report.preview'))!;
        return [await button.getText(), await button.isDisabled()];
      };

      // --- Before the layout's code: Preview's place is held, disabled, beside Save and Cancel ---
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel', 'report.preview']);
      expect(await preview()).toEqual(['Preview', true]);
      expect(await invoke('report.preview')).toEqual({ outcome: 'refused', reason: 'disabled' });

      // --- The layout's own Preview takes the place, and runs ---
      load(TmTestCreateHatch);
      await tmSettleUntil(() => document.querySelector('.tm-test-create') !== null, 'the create layout renders');
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel', 'report.preview']);
      expect(await preview()).toEqual(['Preview', false]);
      expect(await invoke('report.preview')).toEqual({ outcome: 'done' });
      expect(TmTestCreateHatch.previewed).toBe(1);
    });

    it("keeps a held action in More below sm, which stays disabled until the create layout's own takes its place", async () => {
      await browser.viewport(500, 900);
      let load!: (layout: typeof TmTestCreateHatch) => void;
      const create = vi.fn(() => new Promise<typeof TmTestCreateHatch>((resolve) => (load = resolve)));
      await start({ header: 'compact', create, createActions: [{ id: 'report.preview', labelKey: 'tm.testHatch.preview', icon: 'refresh-cw', order: 30 }] });
      await TestBed.inject(Router).navigateByUrl('/17/customers/new');
      await tmSettleUntil(() => create.mock.calls.length > 0, 'the create layout loads');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      await bar(page);
      await tmSettleUntil(() => document.querySelector('[data-tm-action="report.preview"]') === null, 'the bar measures below sm');
      const more = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('tm-page-action-bar-view .tm-page-action-bar__more')!;

      // --- Before the layout's code: Save and Cancel stay in the bar; More holds only the held Preview, so it waits disabled ---
      let actionBar = (await page.getActionBar())!;
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel']);
      expect(more().disabled).toBe(true);
      expect(current()!.actions().filter((action) => action.id === 'report.preview').map((action) => [action.placeholder, action.enabled()])).toEqual([[true, false]]);

      // --- The layout's own Preview takes the held item's place in More, which opens on it ---
      load(TmTestCreateHatch);
      await tmSettleUntil(() => document.querySelector('.tm-test-create') !== null && !more().disabled, 'the create layout renders');
      actionBar = (await page.getActionBar())!;
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel']);
      const menu = await actionBar.openMenu();
      const items = await Promise.all((await menu.getItems()).map(async (item): Promise<[string, boolean]> => [await item.getText(), await item.isDisabled()]));
      expect(items.filter(([label]) => label === 'Preview')).toEqual([['Preview', false]]);
    });

    it("holds no place for the create layout's actions on a stored record", async () => {
      await start({ header: 'compact', createActions: [{ id: 'report.preview', labelKey: 'tm.testHatch.preview', order: 30 }] });
      const page = await open('/17/customers/5');
      const actionBar = await bar(page);
      await invoke('details.edit');
      await tmSettle();
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel']);
      expect(current()!.actions().some((action) => action.id === 'report.preview')).toBe(false);
    });

    it("keeps Mod+S from the browser's save dialog in view mode", async () => {
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      await bar(page);

      const apple = tmIsApplePlatform();
      const event = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: !apple, metaKey: apple, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(TmTestReportHatch.latest!.details.mode()).toBe('view');
    });

    it.each([
      [1280, 3],
      [700, 3],
      [500, 2],
    ])("holds the bar's places before its code lands, in the geometry it then draws, %i px wide", async (width, shown) => {
      setup.extra = true;
      // The theme's tokens, so the header slot has its gap and the buttons their sizes: without them
      // the gap is none, and an extra item in the slot would move none of its neighbours.
      onTestFinished(tmUseTokens());
      await browser.viewport(width, 900);
      // Every deferred block holds its placeholder until the test renders it.
      await start({ header: 'compact' }, DeferBlockBehavior.Manual);
      await open('/17/customers/5');
      const block = await barBlock();
      const end = (): DOMRect => document.querySelector('.tm-page-header__title-row > .tm-page-header__end')!.getBoundingClientRect();
      const visible = (): HTMLButtonElement[] =>
        [...document.querySelectorAll<HTMLButtonElement>('tm-page-action-bar .tm-page-action-bar__button')].filter((button) => button.getClientRects().length > 0);
      // The slot takes the row's free space, so its box cannot see its buttons move along the row: the first
      // button's box and the More trigger's are compared too.
      const boxes = (): number[][] =>
        [visible()[0]!, ...[...document.querySelectorAll('tm-page-action-bar .tm-page-action-bar__more')].filter((more) => more.getClientRects().length > 0)].map(
          (element) => {
            const box = element.getBoundingClientRect();
            return [box.left, box.top, box.width, box.height];
          },
        );

      await tmSettle();
      expect(document.querySelector('tm-page-action-bar-view')).toBeNull();
      expect(visible().map((button) => button.disabled)).toEqual(Array<boolean>(shown).fill(true));
      expect((document.querySelector('.tm-page-action-bar__more') as HTMLButtonElement).disabled).toBe(true);
      const held = end();
      const heldBoxes = boxes();

      await block.render(DeferBlockState.Complete);
      await tmSettle();
      expect(document.querySelector('tm-page-action-bar-view')).not.toBeNull();
      expect(visible()).toHaveLength(shown);
      // Once the view has drawn, the page holds its buttons alone.
      expect(document.querySelectorAll('tm-page-action-bar .tm-page-action-bar__more')).toHaveLength(1);
      const drawn = end();
      expect([drawn.left, drawn.width]).toEqual([held.left, held.width]);
      // The first button and the More trigger stay where the stand-in drew them, at its size.
      expect(boxes()).toEqual(heldBoxes);
    });

    it("shows the live buttons alone, in the stand-in's place, when the bar's code fails before it ever drew", async () => {
      setup.extra = true;
      // The theme's tokens, so the header slot has its gap and the buttons their sizes: without them
      // the gap is none, and an extra item in the slot would move none of its neighbours.
      onTestFinished(tmUseTokens());
      await browser.viewport(1280, 900);
      // Every deferred block holds its placeholder until the test renders it, so the view never draws.
      await start({ header: 'compact' }, DeferBlockBehavior.Manual);
      await open('/17/customers/5');
      const block = await barBlock();
      const end = (): DOMRect => document.querySelector('.tm-page-header__title-row > .tm-page-header__end')!.getBoundingClientRect();
      const shown = <T extends Element>(selector: string): T[] =>
        [...document.querySelectorAll<T>(`tm-page-action-bar ${selector}`)].filter((element) => element.getClientRects().length > 0);
      // The first button's box, which sees a move along the row that the slot's own box cannot.
      const first = (): number[] => {
        const box = shown('.tm-page-action-bar__button')[0]!.getBoundingClientRect();
        return [box.left, box.top, box.width, box.height];
      };
      await tmSettle();
      const held = end();
      const heldFirst = first();
      const standin = shown<HTMLButtonElement>('.tm-page-action-bar__button').map((button) => button.getAttribute('aria-label'));

      await block.render(DeferBlockState.Error);
      await tmSettle();
      // The live fallback's buttons, in the stand-in's order, usable, each naming its action.
      const live = shown<HTMLButtonElement>('.tm-page-action-bar__button');
      expect(live.map((button) => button.getAttribute('aria-label'))).toEqual(standin);
      expect(live.map((button) => [button.disabled, button.hasAttribute('data-tm-action')])).toEqual(Array(standin.length).fill([false, true]));
      // One More trigger shows, the live one, which says why it is disabled.
      const more = shown<HTMLButtonElement>('.tm-page-action-bar__more');
      expect(more).toHaveLength(1);
      expect([more[0]!.disabled, more[0]!.getAttribute('aria-disabled')]).toEqual([false, 'true']);
      // The stand-in stays in the DOM, hidden: the view that would drop it never drew.
      const span = document.querySelector('tm-page-action-bar .tm-page-action-bar__standin');
      expect([span !== null, span?.getClientRects().length]).toEqual([true, 0]);
      const after = end();
      expect([after.left, after.width]).toEqual([held.left, held.width]);
      expect(first()).toEqual(heldFirst);
    });

    it("keeps Save and Cancel usable, and says why the menu is disabled, when the bar's code cannot load", async () => {
      await start({ header: 'compact' });
      const page = await open('/17/customers/5');
      await bar(page);
      await invoke('details.edit');
      await tmSettle();

      await (await barBlock()).render(DeferBlockState.Error);
      await tmSettle();
      const actionBar = (await page.getActionBar())!;
      expect(await actionBar.getButtonIds()).toEqual(['details.save', 'details.cancel']);
      const loader = TestbedHarnessEnvironment.loader(rig.router.fixture);
      const trigger = await loader.getHarness(new HarnessPredicate(TmButtonHarness, { selector: '.tm-page-action-bar__more' }));
      expect(await trigger.getDisabledReason()).toBe("You're offline");

      await (await actionBar.getButton('details.cancel'))!.click();
      await tmSettle();
      expect(TmTestReportHatch.latest!.details.mode()).toBe('view');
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
      const draft = { v: 1, mode: 'edit', contract: 'studio', model: { id: 5, name1: 'Draft' }, baseModifiedAt: null, tabs: {} };
      drafts.save(key, draft);
      const page = await open('/17/customers/5');
      await tmSettleUntil(() => document.querySelector('tm-details-actions') !== null, "the record's actions load");

      expect(await page.getButton('edit')).toBeNull();
      expect(await invoke('details.edit')).toEqual({ outcome: 'refused', reason: 'not-found' });
      const details = TmTestReportHatch.latest!.details;
      details.edit();
      await tmSettle();
      expect([details.mode(), details.can.edit(), details.model()['name1']]).toEqual(['view', true, 'Customer 5']);
      expect(drafts.load(key)).toEqual(draft);
    });

    it("leads the compact header's menu with the page's own Edit, before New", async () => {
      setup.edit = true;
      await start({ header: 'compact', edit: 'page' });
      const actionBar = await bar(await open('/17/customers/5'));

      const menu = await actionBar.openMenu();
      const [first] = await menu.getGroups();
      expect(await first!.getItemLabels()).toEqual(['Edit report', 'New']);
    });

    it('moves focus to the title after a create saves, with no Edit to land on', async () => {
      await start({ edit: 'page' });
      await open('/17/customers/new');
      TmTestReportHatch.latest!.details.update((model) => ({ ...model, code: 'C-009', name1: 'Customer 9', customerType: 'Retail', creditLimit: '0' }));
      rig.api.respond('customers/save', () => customer(9));
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);

      await page.click('save');
      await tmSettleUntil(() => TmTestReportHatch.latest?.details.entity()?.['id'] === 9 && TmTestReportHatch.latest.details.mode() === 'view', 'the saved record shows');
      await tmSettleUntil(() => document.activeElement?.matches('[tmPageTitle]') === true, 'focus moves to the title');
      expect(await page.getButton('edit')).toBeNull();
    });

    it("renders a source page's hatch as the whole body region, under a crumb back to the record's own page", async () => {
      await start({ edit: 'page' });
      await TestBed.inject(Router).navigateByUrl('/17/customer-hatch/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);

      expect(document.querySelector('.tm-details__band--hatch .tm-test-studio')).not.toBeNull();
      expect([await page.getCrumb(), await page.getCrumbHref()]).toEqual([await page.getTitle(), '/17/customers/5']);
    });

    it('gives a source page the compact header it asks for: its title row ends in the action bar, with no toolbar', async () => {
      hatchHeader.set('compact');
      try {
        await start({ edit: 'page' });
        await TestBed.inject(Router).navigateByUrl('/17/customer-hatch/5');
        await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
        expect([document.querySelector('tm-details-frame tm-page-action-bar') !== null, document.querySelector('.tm-details__group')]).toEqual([true, null]);
      } finally {
        hatchHeader.set('standard');
      }
    });

    it('enters edit mode quietly when the layout asks: nothing announced, and focus left where it was', async () => {
      await start({ edit: 'page' });
      await TestBed.inject(Router).navigateByUrl('/17/customer-hatch/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
      const before = document.activeElement;
      const status = await page.getStatus();

      TmTestStudioLayout.latest!.details.edit({ quiet: true });
      await tmSettle();
      expect([TmTestStudioLayout.latest!.details.mode(), await page.getStatus(), document.activeElement]).toEqual(['edit', status, before]);
    });

    it("sends a source page's Cancel to the page it names, where the record shows in view mode", async () => {
      await start({ edit: 'page' });
      await TestBed.inject(Router).navigateByUrl('/17/customer-hatch/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      const studio = TmTestStudioLayout.latest!;
      studio.details.edit({ quiet: true });
      await tmSettle();
      expect(studio.details.mode()).toBe('edit');

      expect(await invoke('details.cancel')).toEqual({ outcome: 'done' });
      await tmSettleUntil(() => TestBed.inject(Router).url === '/17/customers/5', "the customer's own page opens");
      await tmSettleUntil(() => TmTestReportHatch.latest?.details.mode() === 'view', "the customer's page shows it");
    });

    it('leaves the user on the page they went to while the code of a Cancel loaded', async () => {
      await start({ edit: 'page' });
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/17/customer-hatch/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      const studio = TmTestStudioLayout.latest!;
      studio.details.edit({ quiet: true });
      await tmSettle();

      // --- The page goes in the same turn as the press, before the code can land ---
      const cancelled = studio.details.cancel();
      rig.router.fixture.destroy();
      const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
      const back = vi.spyOn(TestBed.inject(Location), 'back').mockReturnValue(undefined);
      expect(await cancelled).toBe(true);
      expect(navigate).not.toHaveBeenCalled();
      expect(back).not.toHaveBeenCalled();
    });

    it("goes Back to the page Cancel names when it opened from there, so Back after it leaves for the page before", async () => {
      await start({ edit: 'page' });
      const router = TestBed.inject(Router);
      // The router hears the history's steps, as a browser's Back.
      router.setUpLocationChangeListener();
      await router.navigateByUrl('/17/aging');
      await open('/17/customers/5');
      await router.navigateByUrl('/17/customer-hatch/5');
      await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
      TmTestStudioLayout.latest!.details.edit({ quiet: true });
      await tmSettle();

      expect(await invoke('details.cancel')).toEqual({ outcome: 'done' });
      await tmSettleUntil(() => router.url === '/17/customers/5', "the customer's own page opens");
      // No second entry of the customer's page: one Back leaves for the page before it.
      TestBed.inject(Location).back();
      await tmSettleUntil(() => router.url === '/17/aging', 'Back opens the page before');
    });

    for (const from of ["the customer's own page", 'nowhere'] as const) {
      it(`keeps the record in view mode when the way to the page Cancel names is refused, opened from ${from}`, async () => {
        await start({ edit: 'page' });
        const router = TestBed.inject(Router);
        router.setUpLocationChangeListener();
        if (from !== 'nowhere') {
          await open('/17/customers/5');
        }
        await router.navigateByUrl('/17/customer-hatch/5');
        await tmSettleUntil(() => TmTestStudioLayout.latest?.details.status() === 'ready', 'the studio lands');
        const studio = TmTestStudioLayout.latest!;
        // The hatch page's own leave check refuses every way out, as a guard would.
        const host = rig.router.fixture.debugElement.query((node) => (node.nativeNode as Element).localName === 'tm-test-studio-hatch-page');
        host.injector.get(ɵTmLeaveChecks).add(() => false, host.injector.get(DestroyRef));
        studio.details.edit({ quiet: true });
        await tmSettle();

        expect(await invoke('details.cancel')).toEqual({ outcome: 'done' });
        await tmSettle();
        expect([router.url, studio.details.mode()]).toEqual(['/17/customer-hatch/5', 'view']);
      });
    }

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

  describe('as a page outside the details host', () => {
    it('shows the page\'s primary actions, opens its menu actions, and invokes them', async () => {
      await start({});
      await TestBed.inject(Router).navigateByUrl('/17/aging');
      await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the bar loads');
      const actionBar = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmPageActionBarHarness);

      expect(await actionBar.getButtonIds()).toEqual(['report.refresh', 'report.export']);
      expect(await actionBar.getButtonNames()).toEqual(['Refresh', 'Export']);
      await (await actionBar.getButton('report.export'))!.click();
      const menu = await actionBar.openMenu();
      expect(await Promise.all((await menu.getGroups()).map((group) => group.getItemLabels()))).toEqual([['Print', 'Share']]);
      await menu.clickItem('Share');
      await tmSettle();
      expect(ran).toEqual(['export', 'share']);
    });

    it("marks a toggle's button pressed, and leaves a plain button unmarked", async () => {
      exportPressed.set(false);
      await start({});
      await TestBed.inject(Router).navigateByUrl('/17/aging');
      await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the bar loads');
      const button = (id: string): HTMLElement => document.querySelector<HTMLElement>(`tm-page-action-bar-view [data-tm-action="${id}"]`)!;

      expect(button('report.export').getAttribute('aria-pressed')).toBe('false');
      expect(button('report.refresh').hasAttribute('aria-pressed')).toBe(false);
      exportPressed.set(true);
      await tmSettle();
      expect(button('report.export').getAttribute('aria-pressed')).toBe('true');
    });

    it("keeps the More actions trigger's place, disabled, when the page has no menu actions", async () => {
      setup.menu = false;
      await start({});
      await TestBed.inject(Router).navigateByUrl('/17/aging');
      await tmSettleUntil(() => document.querySelector('tm-page-action-bar-view') !== null, 'the bar loads');

      expect((document.querySelector('tm-page-action-bar-view .tm-page-action-bar__more') as HTMLButtonElement | null)?.disabled).toBe(true);
    });
  });
});
