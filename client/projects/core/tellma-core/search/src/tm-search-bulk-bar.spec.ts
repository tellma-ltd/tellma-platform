// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { computed, signal, type WritableSignal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import {
  TmApiError,
  TmUrls,
  type TmActionMetadata,
  type TmEntitiesChunk,
  type TmEntityActionDeclaration,
  type TmEntityDeclarationInput,
  type TmJson,
  type TmJsonObject,
  type TmQueryRowSet,
  type TmSearchPageActionDeclaration,
} from '@tellma/core';
import { TmOutcomeToasts } from '@tellma/core/attention';
import { TmPageState } from '@tellma/core/memory';
import { TmPageContextHarness, TmSearchPageHarness, tmTestEntities, type TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { TmToasts } from '@tellma/core-ui/toast';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmGapOf, tmLayoutItems, tmSpaceBetween, tmStartInset } from '../../src/routes/tm-layout.testing.util';
import { ɵtmSearchBulkRunLoader } from './tm-search-bulk-bar';

// The search page's selection bar and bulk actions over the entity rig's
// customers, routed at /17/customers and written through the fake API: the
// bar in the leading group's place with its count, in full and below sm,
// and Clear selection with focus on the results; one selection across
// pages; the Actions menu's groups, with Export's stubs, the entity's own
// actions, a declared page action and the deletes; a bulk deactivate
// announced with no toast, the selection cleared, the lists marked stale
// and the page read again; a delete asked first; a 404 and a 422
// `Fk.InUse` listing the rows by name, the selection kept; a warning
// answered without some rows, and a warning declined; the maxIds cap and a
// missing grant, each disabling the actions with its reason; a second
// action refused while one runs; a declared action over the selection,
// through the warnings, and one hidden while its grant is missing;
// `search.select`; the selection kept through a change of query and view,
// and made in the tiles; the entity's own actions over the selection (their
// group and icons, one run at once, one asking first, one opening its
// dialog, one starting a job, and the rows kept after a warning); and the
// telemetry.

/** One customer as the fake server holds it, by select term. */
type TmCustomerRow = Readonly<Record<string, TmJson>>;

/** Customers' search members under test: three columns ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code' };

/** The breakpoints from the narrowest up. */
const WIDTHS: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/**
 * The customers the fake server holds: `count` of them, coded in order.
 *
 * @param count - How many.
 * @returns The rows.
 */
function customers(count: number): readonly TmCustomerRow[] {
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    return {
      Id: id,
      Code: `C-${String(id).padStart(3, '0')}`,
      Name1: `Customer ${id}`,
      Name2: `عميل ${id}`,
      'Currency.Id': 'SAR',
      'Currency.Code': 'SAR',
      IsActive: true,
    };
  });
}

/**
 * The answer of a query over rows: the page the body's skip and take name, each row's terms in the select's order, and the count.
 *
 * @param all - The rows.
 * @returns The responder.
 */
function answer(all: readonly TmCustomerRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const terms = String(body['select']).split(',');
    const skip = Number(body['skip'] ?? 0);
    const take = Number(body['take'] ?? all.length);
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.slice(skip, skip + take).map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length } as unknown as TmJsonObject;
  };
}

/** What a spec opens the page with. */
interface TmOpenOptions extends TmEntityRigOptions {
  /** The rows the server holds; three when omitted. */
  readonly rows?: readonly TmCustomerRow[];
  /** The width the page opens at; `xl` when omitted. */
  readonly width?: TmBreakpoint;
}

/** What a spec drives. */
interface TmOpened {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The page's harness. */
  readonly page: TmSearchPageHarness;
  /** The width the breakpoints report, which a spec sets as a resize would. */
  readonly width: WritableSignal<TmBreakpoint>;
}

/**
 * The rendered search host.
 *
 * @returns Its element.
 */
function host(): HTMLElement {
  return document.querySelector<HTMLElement>('tm-search-host')!;
}

/**
 * Whether the page is settled: rendered, and no read runs.
 *
 * @returns Whether it is.
 */
function settled(): boolean {
  const region = document.querySelector('tm-search-host .tm-search-host__region');
  return region !== null && region.getAttribute('aria-busy') !== 'true';
}

/**
 * Opens the customers' search page and waits for its first read and its selection bar's code.
 *
 * @param options - The rig's options, the rows and the width.
 * @returns What the spec drives.
 */
async function open(options: TmOpenOptions = {}): Promise<TmOpened> {
  const width = signal<TmBreakpoint>(options.width ?? 'xl');
  const breakpoints: Partial<TmBreakpoints> = {
    current: width.asReadonly(),
    atLeast: (at) => computed(() => WIDTHS.indexOf(width()) >= WIDTHS.indexOf(at)),
  };
  const providers = [{ provide: TmBreakpoints, useValue: breakpoints }, ...(options.providers ?? [])];
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, ...options, providers });
  rig.api.respond('customers/query', answer(options.rows ?? customers(3)));
  await rig.router.navigateByUrl('/17/customers');
  await tmSettleUntil(settled, 'the search page settles');
  await tmSettleUntil(() => host().querySelector('tm-search-bulk') !== null, 'the selection bar loads');
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page, width };
}

/**
 * The calls the fake API received on a route.
 *
 * @param api - The fake API.
 * @param route - The route.
 * @returns The calls, oldest first.
 */
function calls(api: TmFakeApi, route: string): TmFakeApiCall[] {
  return api.calls().filter((call) => call.route === route);
}

/**
 * The confirmations a write was sent with.
 *
 * @param call - The call.
 * @returns The keys.
 */
function keysOf(call: TmFakeApiCall): readonly string[] {
  return (call.options as { readonly confirmations?: readonly string[] }).confirmations ?? [];
}

/**
 * The events of a name the page reported, by their properties.
 *
 * @param rig - The rig.
 * @param name - The event's name.
 * @returns Each event's properties, oldest first.
 */
function events(rig: TmEntityRig, name: string): unknown[] {
  return rig.telemetry
    .recent()
    .filter((item) => item.kind === 'event' && item.name === name)
    .map((item) => item.props);
}

/**
 * Selects rows by their indexes on screen, one click each, and settles.
 *
 * @param page - The page.
 * @param rows - The rows' indexes.
 */
async function select(page: TmSearchPageHarness, ...rows: number[]): Promise<void> {
  for (const row of rows) {
    await page.toggleRowSelected(row);
  }
  await tmSettle();
}

/**
 * Clicks an item of the selection bar's Actions menu.
 *
 * @param page - The page.
 * @param label - The item's label.
 */
async function run(page: TmSearchPageHarness, label: string): Promise<void> {
  await (await page.openSelectionActions()).clickItem(label);
  await tmSettle();
}

/**
 * The question a destructive action asks, once it opens.
 *
 * @param rig - The rig.
 * @returns Its harness.
 */
async function confirmation(rig: TmEntityRig): Promise<TmConfirmHarness> {
  await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
  return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness);
}

/** The open modals, topmost last. */
function modals(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('tm-modal-shell')];
}

/**
 * Clicks a button of the topmost modal by its text, and settles.
 *
 * @param text - The button's text.
 */
async function choose(text: string): Promise<void> {
  const button = [...modals().at(-1)!.querySelectorAll<HTMLButtonElement>('button')].find((candidate) => candidate.textContent?.trim() === text);
  expect(button, `a button "${text}"`).toBeDefined();
  button!.click();
  await tmSettle();
}

/**
 * The error dialog's title and items, once it opens.
 *
 * @returns Its title and the items it lists.
 */
async function errorDialog(): Promise<{ readonly title: string; readonly items: readonly string[] }> {
  await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-error-dialog-content, tm-modal-shell [role="alertdialog"]') !== null, 'the error dialog opens');
  const dialog = document.querySelector<HTMLElement>('tm-modal-shell [role="alertdialog"]') ?? modals().at(-1)!;
  const title = dialog.querySelector('h2, [id$="-title"]')?.textContent?.trim() ?? '';
  const items = [...dialog.querySelectorAll('li')].map((item) => item.textContent?.trim() ?? '');
  return { title, items };
}

/**
 * A 409 asking to confirm one warning on some customers.
 *
 * @param key - The warning's key.
 * @param ids - The customers it names.
 * @returns The error.
 */
function warning(key: string, ids: readonly number[]): TmApiError {
  return new TmApiError({
    kind: 'confirmation',
    status: 409,
    code: 'confirmation-required',
    problem: {
      code: 'confirmation-required',
      status: 409,
      instance: 'trace-4',
      title: 'Confirmation required',
      detail: 'Some customers have open invoices.',
      errors: [],
      errorDetails: { confirmations: [{ key, ids: [...ids] }] },
    },
  });
}

/**
 * The recorded Entities chunk, with the customers' maxIds set.
 *
 * @param maxIds - How many ids one request may name.
 * @returns The chunk.
 */
function capped(maxIds: number): TmEntitiesChunk {
  const { chunk } = tmTestEntities();
  return {
    ...chunk,
    entities: chunk.entities.map((entity) => (entity.name === 'acme.Customer' ? { ...entity, limits: { ...entity.limits, maxIds } } : entity)),
  };
}

/**
 * An entity action's metadata, with the defaults the customers' actions share.
 *
 * @param name - The action's name.
 * @param patch - What differs from the defaults.
 * @returns The metadata.
 */
function action(name: string, patch: Partial<TmActionMetadata>): TmActionMetadata {
  return {
    name,
    kind: 'entity',
    builtIn: false,
    action: null,
    labelKey: `Acme_Customer_Action_${name}`,
    mutation: true,
    idempotent: false,
    destructive: false,
    singleTarget: false,
    supportsFilter: false,
    result: 'own',
    ...patch,
  };
}

/**
 * The recorded Entities chunk, the customers with actions of their own in
 * place of the recorded ones: an archive that asks first, a refresh of the
 * terms that runs at once, an invite with an argument, a recalculation that
 * starts a job, a single-target run-now and a rename declared `bulk: false`.
 *
 * @param recalculates - What the recalculation declares it returns; the job it starts when omitted.
 * @returns The chunk.
 */
function actionsChunk(recalculates: TmActionMetadata['result'] = 'job'): TmEntitiesChunk {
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
              action('archive', { labelFallback: 'Archive', destructive: true, result: 'none' }),
              action('rename', { labelFallback: 'Rename', result: 'none' }),
              action('refresh-terms', { labelFallback: 'Refresh terms', result: 'entities' }),
              action('invite', {
                labelFallback: 'Invite',
                arguments: { type: 'object' },
                fields: [{ name: 'message', labelKey: 'Invite_Message', labelFallback: 'Message', required: false, value: { type: 'string', nullable: true } }],
              }),
              action('recalculate', { labelFallback: 'Recalculate', result: recalculates }),
              action('run-now', { labelFallback: 'Run now', singleTarget: true, result: 'job' }),
            ],
          },
    ),
  };
}

/** The customers' action declarations: the archive with its icon first, and the rename kept off a selection. */
const ACTIONS: readonly TmEntityActionDeclaration<'acme.Customer'>[] = [
  { name: 'archive', icon: 'trash' },
  { name: 'rename', bulk: false },
];

/**
 * Opens the customers' search page with actions of their own.
 *
 * @param options - The rig's other options, the rows and the width.
 * @returns What the spec drives.
 */
function openWithActions(options: TmOpenOptions = {}): Promise<TmOpened> {
  return open({ chunk: actionsChunk(), actions: ACTIONS, ...options });
}

/**
 * A 422 whose `Fk.InUse` sits at rows of the request's ids.
 *
 * @param rows - The rows' indexes in the ids sent.
 * @returns The error.
 */
function inUse(...rows: number[]): TmApiError {
  return new TmApiError({
    kind: 'validation',
    status: 422,
    code: 'validation',
    problem: {
      code: 'validation',
      status: 422,
      instance: 'trace-5',
      errors: rows.map((row) => ({ path: `ids[${row}]`, code: 'Fk.InUse', message: 'An invoice uses this customer.' })),
    },
  });
}

describe("the search page's selection bar and bulk actions", () => {
  // The route's code and the chunks a first read loads (its return, and the selection bar, which a settled page
  // waits for) load once up front: each file's first test waits on its page with a 4 s deadline, which a cold fetch
  // of that code from the test server must not spend.
  beforeAll(async () => {
    await Promise.all([import('@tellma/core/search' as string), import('./tm-search-return'), import('./tm-search-bulk-bar'), import('./tm-search-bulk-run')]);
  });

  describe('the selection bar', () => {
    it("takes the leading group's place while rows are selected, and Clear selection gives it back with focus on the results", async () => {
      const { page } = await open();
      expect(await page.getSelectionText()).toBeNull();
      expect(await page.getCreate()).not.toBeNull();

      await select(page, 0, 2);
      expect(await page.getSelectionText()).toBe('2 items selected');
      expect(await page.getCreate()).toBeNull();
      expect(contexts().current()?.state).toEqual(expect.objectContaining({ selectedIds: [1, 3], selectedCount: 2 }));

      await page.clearSelection();
      await tmSettle();
      expect(await page.getSelectionText()).toBeNull();
      expect(await page.getCreate()).not.toBeNull();
      expect(document.activeElement?.closest('.tm-search-host__region')).not.toBeNull();
    });

    it("lines up its count, Actions and Clear selection one gap apart from the start of the toolbar's slot", async () => {
      // The theme's tokens, so the toolbar's slot has its gap: without it it is none, and an extra item in the slot
      // would move nothing.
      onTestFinished(tmUseTokens());
      // A page wide enough to hold the bar, whose slot clips what it cannot hold.
      const viewport = [window.innerWidth, window.innerHeight] as const;
      await browser.viewport(1280, 900);
      onTestFinished(() => browser.viewport(...viewport));
      // A menu page action loads More's menu, which stays in the slot while a selection empties it.
      const review: TmSearchPageActionDeclaration = { id: 'acme.customer.review', labelKey: 'Acme_Review', group: 'menu', run: () => Promise.resolve() };
      const { page } = await open({ customer: { ...CUSTOMER, pageActions: [review] }, labels: { en: { Acme_Review: 'Review' } } });
      await tmSettleUntil(() => host().querySelector('.tm-search-host__more tm-menu') !== null, "More's menu loads");

      await select(page, 0);
      expect(host().querySelector('.tm-search-host__more tm-menu')).not.toBeNull();
      // The slot's drawn items end with the bar. The test app runs without the app's global styles, so the stand-in of
      // Export and Import, which they hide while rows are selected, still shows before it here.
      const slot = host().querySelector('.tm-page-header__toolbar-start')!;
      const drawn = tmLayoutItems(slot).filter((item) => item.getBoundingClientRect().width > 0);
      const bar = ['count', 'actions', 'clear'].map((part) => host().querySelector(`[data-tm-selection-${part}]`));
      expect(drawn.slice(-3)).toEqual(bar);
      // An empty item among them would still take a gap, which would show as two between the drawn items around it.
      expect(tmGapOf(slot)).toBe(8);
      expect(tmStartInset(drawn[0]!, slot)).toBeCloseTo(0, 1);
      const spaces = drawn.slice(1).map((item, index) => Math.round(tmSpaceBetween(drawn[index]!, item) * 10) / 10);
      expect(spaces).toEqual(spaces.map(() => 8));
    });

    it('shows the short count below sm', async () => {
      const { page } = await open({ width: 'xs' });
      // Below md the tiles show; the grid's checkboxes are the view the spec drives.
      await page.setView('Grid');
      await tmSettleUntil(() => host().querySelector('tm-grid') !== null, 'the grid shows');
      await select(page, 0);
      expect(await page.getSelectionText()).toBe('1 selected');
    });

    it('takes the whole toolbar row below sm: the pager leaves while rows are selected and comes back on Clear', async () => {
      const { page } = await open({ width: 'xs' });
      await page.setView('Grid');
      await tmSettleUntil(() => host().querySelector('tm-grid') !== null, 'the grid shows');
      expect(host().querySelector('tm-pager')).not.toBeNull();

      await select(page, 0);
      // Nothing is left at the row's end: Refresh and the toggles are folded, and the pager has left.
      expect(host().querySelector('tm-pager')).toBeNull();
      expect(host().querySelector('[data-tm-refresh], tm-segmented[data-tm-view]')).toBeNull();
      expect(await page.hasMore()).toBe(false);

      await page.clearSelection();
      await tmSettle();
      expect(host().querySelector('tm-pager')).not.toBeNull();
      expect(await page.hasMore()).toBe(true);
    });

    it('keeps one selection across pages and acts on every selected row', async () => {
      const { api, page } = await open({ rows: customers(60) });
      api.respond('customers/deactivate', null);
      await select(page, 0);
      await (await page.getPager()).next();
      await tmSettleUntil(settled, 'the second page reads');
      await select(page, 1);
      expect(await page.getSelectionText()).toBe('2 items selected');

      await run(page, 'Deactivate');
      await tmSettleUntil(() => calls(api, 'customers/deactivate').length === 1, 'the write is sent');
      expect(calls(api, 'customers/deactivate')[0]!.body).toEqual({ ids: [1, 52], returnEntities: false });
    });

    it('keeps the selection through a change of text, filter, tab and order, and of the view', async () => {
      const { page } = await open({ customer: { ...CUSTOMER, tabs: [{ key: 'all', labelKey: 'Acme_Customer_TabAll' }, { key: 'open', labelKey: 'Acme_Customer_TabOpen', queryex: 'CreditLimit > 0' }] } });
      await select(page, 0, 2);
      const patches: TmJsonObject[] = [{ q: 'Customer' }, { filter: 'CreditLimit > 0' }, { tab: 'open' }, { order: 'Name desc' }];
      for (const patch of patches) {
        expect(await contexts().invoke('search.query', patch)).toEqual(expect.objectContaining({ outcome: 'done' }));
        await tmSettleUntil(settled, 'the page reads again');
        expect(await page.getSelectionText()).toBe('2 items selected');
      }
      await page.setView('Tiles');
      await tmSettleUntil(() => host().querySelector('tm-tiles .tm-tiles__item[data-index]') !== null, 'the tiles show');
      expect(await page.getSelectionText()).toBe('2 items selected');
      expect(contexts().current()?.state).toEqual(expect.objectContaining({ selectedIds: [1, 3] }));
    });

    it('shows no checks on the tiles: a selection is made in the grid', async () => {
      await open({ width: 'xs' });
      await tmSettleUntil(() => host().querySelector('tm-tiles .tm-tiles__item[data-index]') !== null, 'the tiles show');
      expect(host().querySelector('.tm-tiles__item [data-tm-check]')).toBeNull();
    });

    it("lists its groups in order: Export's stubs, the state, the entity's actions, the declared ones, then Delete", async () => {
      const read: TmSearchPageActionDeclaration = { id: 'acme.customer.flag', labelKey: 'Acme_Flag', selection: true, run: () => Promise.resolve() };
      const { page } = await open({ customer: { ...CUSTOMER, pageActions: [read] }, labels: { en: { Acme_Flag: 'Flag' } } });
      await select(page, 0);

      const menu = await page.openSelectionActions();
      const groups = await menu.getGroups();
      const labels = await Promise.all(groups.map((group) => group.getItemLabels()));
      expect(labels[0]).toEqual(['Export', 'Export for import']);
      expect(labels[1]).toEqual(['Activate', 'Deactivate']);
      expect(labels.at(-2)).toEqual(['Flag']);
      expect(labels.at(-1)).toEqual(['Delete']);
      // The declared action over the selection is never a More item.
      expect(await page.hasMore()).toBe(false);
    });
  });

  describe('a bulk action', () => {
    it('deactivates the selection: announced with no toast, the selection cleared, the lists marked stale and the page read again', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page, rig } = await open();
      const toasts = vi.spyOn(TestBed.inject(TmToasts), 'show');
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      const answers: ((value: unknown) => void)[] = [];
      api.respond('customers/deactivate', () => new Promise((resolve) => answers.push(resolve)));
      await select(page, 0, 1, 2);
      const before = calls(api, 'customers/query').length;

      await run(page, 'Deactivate');
      await tmSettleUntil(() => answers.length === 1, 'the write is sent');
      // Busy while it runs, the page still usable; a second run is refused.
      expect(await page.isSelectionBusy()).toBe(true);
      expect(await contexts().invoke('search.activate', {})).toEqual({ outcome: 'refused', reason: 'busy' });

      answers[0]!(null);
      await tmSettleUntil(() => calls(api, 'customers/query').length === before + 1, 'the page reads again');
      await tmSettleUntil(settled, 'the page settles');
      expect(await page.getSelectionText()).toBeNull();
      expect(announce).toHaveBeenCalledWith('3 items deactivated.', 'polite');
      expect(toasts).not.toHaveBeenCalled();
      expect(stale).toHaveBeenCalledWith({ tenantId: TestBed.inject(TmUrls).tenantId(), entity: 'acme.Customer' });
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'search.deactivate', count: '2-10', outcome: 'ok' }]);
      // The bar left with the selection, so focus moves to the results.
      await tmSettleUntil(() => document.activeElement?.closest('.tm-search-host__region') != null, 'focus moves to the results');
    });

    it('deletes after asking "Delete 2 items?", sending the ids alone', async () => {
      const { api, page, rig } = await open();
      api.respond('customers/delete', null);
      await select(page, 0, 1);

      await run(page, 'Delete');
      const confirm = await confirmation(rig);
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Delete 2 items?', 'This cannot be undone.']);
      await confirm.choose('Delete');
      await tmSettleUntil(() => calls(api, 'customers/delete').length === 1, 'the delete is sent');
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');
      expect(calls(api, 'customers/delete')[0]!.body).toEqual({ ids: [1, 2] });
    });

    it('lists the rows a 404 names by their display names, and keeps the selection', async () => {
      const { api, page, rig } = await open();
      api.respond('customers/deactivate', () => {
        throw new TmApiError({
          kind: 'not-found',
          status: 404,
          code: 'not-found',
          problem: { code: 'not-found', status: 404, instance: 'trace-7', arguments: { resource: 'acme.Customer', ids: [2] } },
        });
      });
      await select(page, 0, 1);

      await run(page, 'Deactivate');
      const shown = await errorDialog();
      expect(shown.title).toBe('1 item no longer exists');
      expect(shown.items).toEqual(['C-002 - Customer 2']);
      expect(await page.getSelectionText()).toBe('2 items selected');
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'search.deactivate', count: '2-10', outcome: 'not-found' }]);
    });

    it('lists every row sent when a 404 names none', async () => {
      const { api, page } = await open();
      api.respond('customers/deactivate', () => {
        throw new TmApiError({
          kind: 'not-found',
          status: 404,
          code: 'not-found',
          problem: { code: 'not-found', status: 404, instance: 'trace-8', arguments: { resource: 'acme.Customer' } },
        });
      });
      await select(page, 0, 1);

      await run(page, 'Deactivate');
      const shown = await errorDialog();
      expect(shown.title).toBe('2 items no longer exist');
      expect(shown.items).toEqual(['C-001 - Customer 1', 'C-002 - Customer 2']);
    });

    it('lists the rows a 422 Fk.InUse names at their ids, and keeps the selection', async () => {
      const { api, page, rig } = await open();
      api.respond('customers/delete', () => {
        throw new TmApiError({
          kind: 'validation',
          status: 422,
          code: 'validation',
          problem: {
            code: 'validation',
            status: 422,
            instance: 'trace-5',
            errors: [
              { path: 'ids[0]', code: 'Fk.InUse', message: 'An invoice uses this customer.' },
              { path: 'ids[2]', code: 'Fk.InUse', message: 'An invoice uses this customer.' },
            ],
          },
        });
      });
      await select(page, 0, 1, 2);

      await run(page, 'Delete');
      await (await confirmation(rig)).choose('Delete');
      const shown = await errorDialog();
      expect(shown.title).toBe('2 items are in use');
      expect(shown.items).toEqual(['C-001 - Customer 1', 'C-003 - Customer 3']);
      expect(await page.getSelectionText()).toBe('3 items selected');
    });

    it('continues without the rows a warning names, then sends the rest with the warning confirmed', async () => {
      const { api, page } = await open();
      const answers: (() => unknown)[] = [
        () => {
          throw warning('Acme_Customer_HasOpenInvoices', [2]);
        },
        () => null,
      ];
      api.respond('customers/deactivate', () => answers.shift()!());
      await select(page, 0, 1, 2);

      await run(page, 'Deactivate');
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Continue without this one');
      await tmSettleUntil(() => calls(api, 'customers/deactivate').length === 2, 'the rest is sent');
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');

      const sent = calls(api, 'customers/deactivate');
      expect(sent.map((call) => (call.body as TmJsonObject)['ids'])).toEqual([
        [1, 2, 3],
        [1, 3],
      ]);
      expect(sent.map(keysOf)).toEqual([[], []]);
    });

    it('changes nothing when a warning is declined, and keeps the selection', async () => {
      const { api, page, rig } = await open();
      api.respond('customers/deactivate', () => {
        throw warning('Acme_Customer_HasOpenInvoices', [1, 2]);
      });
      await select(page, 0, 1);
      const before = calls(api, 'customers/query').length;

      await run(page, 'Deactivate');
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Cancel');
      await tmSettleUntil(() => events(rig, 'tm.search.bulk').length === 1, 'the action ends');

      expect(await page.getSelectionText()).toBe('2 items selected');
      expect(calls(api, 'customers/deactivate')).toHaveLength(1);
      expect(calls(api, 'customers/query')).toHaveLength(before);
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'search.deactivate', count: '2-10', outcome: 'declined' }]);
    });
  });

  describe("the entity's own actions", () => {
    it('list those a selection can run after the state, with their declared icons, leaving out single-target ones and those declared bulk: false', async () => {
      const { page } = await openWithActions();
      await select(page, 0);
      const groups = await (await page.openSelectionActions()).getGroups();
      const labels = await Promise.all(groups.map((group) => group.getItemLabels()));
      expect(labels).toEqual([['Export', 'Export for import'], ['Activate', 'Deactivate'], ['Archive', 'Refresh terms', 'Invite', 'Recalculate'], ['Delete']]);
      expect(contexts().action('acme.customer.archive')).toEqual(expect.objectContaining({ icon: 'trash', destructive: true }));
      expect(contexts().action('acme.customer.run-now')).toBeUndefined();
      expect(contexts().action('acme.customer.rename')).toBeUndefined();
    });

    it('run one with no arguments at once over the selection: announced with no toast, and the page read again', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page, rig } = await openWithActions();
      const toasts = vi.spyOn(TestBed.inject(TmToasts), 'show');
      api.respond('customers/refresh-terms', null);
      await select(page, 0, 1, 2);
      const before = calls(api, 'customers/query').length;

      await run(page, 'Refresh terms');
      await tmSettleUntil(() => calls(api, 'customers/query').length === before + 1, 'the page reads again');
      expect(calls(api, 'customers/refresh-terms').map((call) => call.body)).toEqual([expect.objectContaining({ ids: [1, 2, 3], returnEntities: false })]);
      expect(await page.getSelectionText()).toBeNull();
      expect(announce).toHaveBeenCalledWith('Refresh terms ran on 3 items.', 'polite');
      expect(toasts).not.toHaveBeenCalled();
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'acme.customer.refresh-terms', count: '2-10', outcome: 'ok' }]);
    });

    it('clear the selection and read the page again over a commit whose result was lost, announcing no success', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page, rig } = await openWithActions();
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      const present = vi.spyOn(TestBed.inject(TmErrorPresenter), 'present').mockResolvedValue(undefined);
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      const lost = new TmApiError({ kind: 'server', status: 500, code: 'committed-result-lost' });
      api.respond('customers/refresh-terms', () => {
        throw lost;
      });
      await select(page, 0, 1);
      const before = calls(api, 'customers/query').length;

      await run(page, 'Refresh terms');
      await tmSettleUntil(() => calls(api, 'customers/query').length === before + 1, 'the page reads again');
      await tmSettleUntil(() => present.mock.calls.length === 1, 'the failure shows');
      expect(present).toHaveBeenCalledWith(lost, { kind: 'action', entity: 'acme.Customer', mutation: true });
      expect(await page.getSelectionText()).toBeNull();
      expect(stale).toHaveBeenCalledWith({ tenantId: TestBed.inject(TmUrls).tenantId(), entity: 'acme.Customer' });
      expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('Refresh terms'), 'polite');
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'acme.customer.refresh-terms', count: '2-10', outcome: 'error' }]);
    });

    it('say a run answered by a gateway error may have gone through, with no Try again, and keep the selection', async () => {
      const { api, page } = await openWithActions();
      api.respond('customers/refresh-terms', () => {
        throw new TmApiError({ kind: 'server', status: 504, code: 'unexpected-response' });
      });
      await select(page, 0, 1);

      await run(page, 'Refresh terms');
      // The real presenter shows its dialog.
      const shown = (): string => document.querySelector('tm-modal-shell')?.textContent ?? '';
      await tmSettleUntil(() => shown().includes("We couldn't confirm this"), 'the error dialog opens');
      expect(shown()).toContain('Check whether it went through before you try again.');
      expect(shown()).not.toContain('Try again');
      expect(calls(api, 'customers/refresh-terms')).toHaveLength(1);
      expect(await page.getSelectionText()).not.toBeNull();
    });

    it('ask a destructive one\'s default question first, "Run “Archive” on 2 items?"', async () => {
      const { api, page, rig } = await openWithActions();
      api.respond('customers/archive', null);
      await select(page, 0, 1);

      await run(page, 'Archive');
      const confirm = await confirmation(rig);
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Run “Archive” on 2 items?', 'This can\'t be undone.']);
      await confirm.choose('Archive');
      await tmSettleUntil(() => calls(api, 'customers/archive').length === 1, 'the action is sent');
      expect(calls(api, 'customers/archive')[0]!.body).toEqual({ ids: [1, 2] });
    });

    it('open the dialog of one with arguments, whose dismissal changes nothing and keeps the selection', async () => {
      const { api, page, rig } = await openWithActions();
      await select(page, 0, 1);

      await run(page, 'Invite');
      await tmSettleUntil(() => modals().at(-1)?.querySelector('tm-form-field') != null, 'the dialog opens');
      await choose('Cancel');
      await tmSettleUntil(() => events(rig, 'tm.search.bulk').length === 1, 'the action ends');
      expect(events(rig, 'tm.search.bulk')).toEqual([{ action: 'acme.customer.invite', count: '2-10', outcome: 'dismissed' }]);
      expect(calls(api, 'customers/invite')).toHaveLength(0);
      expect(await page.getSelectionText()).toBe('2 items selected');
    });

    it("toast a job one starts, which tracks it, with no announcement", async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await openWithActions();
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
      api.respond('customers/recalculate', { jobId: 12 });
      await select(page, 0, 1);

      await run(page, 'Recalculate');
      await tmSettleUntil(() => started.mock.calls.length === 1, 'the job toasts');
      expect(started).toHaveBeenCalledWith(12);
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');
      expect(announce).not.toHaveBeenCalledWith(expect.stringContaining('Recalculate'), 'polite');
    });

    it("follow no job for one whose own result looks like a started job's, and announce it like any other", async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await openWithActions({ chunk: actionsChunk('own') });
      const started = vi.spyOn(TestBed.inject(TmOutcomeToasts), 'jobStarted').mockReturnValue(undefined as never);
      api.respond('customers/recalculate', { jobId: 12, resourceId: null });
      await select(page, 0, 1);

      await run(page, 'Recalculate');
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');
      expect(announce).toHaveBeenCalledWith('Recalculate ran on 2 items.', 'polite');
      expect(started).not.toHaveBeenCalled();
    });

    it('count the rows kept after a warning, and place a row error against them', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await openWithActions();
      const answers: (() => unknown)[] = [
        () => {
          throw warning('Acme_Customer_HasOpenInvoices', [2]);
        },
        () => null,
        () => {
          throw warning('Acme_Customer_HasOpenInvoices', [2]);
        },
        () => {
          throw inUse(1);
        },
      ];
      api.respond('customers/refresh-terms', () => answers.shift()!());

      // Continued without the second row: two rows ran.
      await select(page, 0, 1, 2);
      await run(page, 'Refresh terms');
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Continue without this one');
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');
      expect(announce).toHaveBeenCalledWith('Refresh terms ran on 2 items.', 'polite');

      // Continued without the second row again: the in-use row at ids[1] of the rows kept is the third.
      await tmSettleUntil(settled, 'the page settles');
      await select(page, 0, 1, 2);
      await run(page, 'Refresh terms');
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Continue without this one');
      const shown = await errorDialog();
      expect(shown.items).toEqual(['C-003 - Customer 3']);
      expect(calls(api, 'customers/refresh-terms').map((call) => (call.body as TmJsonObject)['ids'])).toEqual([
        [1, 2, 3],
        [1, 3],
        [1, 2, 3],
        [1, 3],
      ]);
    });
  });

  describe('the disabled reasons', () => {
    it('disable every action past the entity\'s maxIds, saying "Select at most {max} items"', async () => {
      const { page } = await open({ chunk: capped(2) });
      await select(page, 0, 1);
      let menu = await page.openSelectionActions();
      expect(await menu.getDisabledReason('Deactivate')).toBeNull();
      // The menu closes as the user closes it, with Escape.
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await tmSettleUntil(() => document.querySelector('.tm-menu__panel') === null, 'the menu closes');

      await select(page, 2);
      menu = await page.openSelectionActions();
      for (const label of ['Activate', 'Deactivate', 'Delete']) {
        expect(await menu.getDisabledReason(label)).toBe('Select at most 2 items');
      }
      expect(await contexts().invoke('search.deactivate', {})).toEqual(expect.objectContaining({ outcome: 'refused', reason: 'disabled' }));
    });

    it('disable each action whose grant is missing, saying which permission it needs', async () => {
      const { page } = await open({ access: { securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      await select(page, 0);
      const menu = await page.openSelectionActions();
      expect(await menu.getDisabledReason('Deactivate')).toBeTruthy();
      expect(await menu.getDisabledReason('Delete')).toBeTruthy();
    });
  });

  describe('the page actions', () => {
    it('run a declared action over the selection through the warnings, with the rows and the confirmed keys', async () => {
      const sends: { readonly ids: readonly unknown[]; readonly confirmations: readonly string[] }[] = [];
      let first = true;
      const flag: TmSearchPageActionDeclaration = {
        id: 'acme.customer.flag',
        labelKey: 'Acme_Flag',
        selection: true,
        run: (search, ids, confirmations) => {
          sends.push({ ids, confirmations });
          if (first) {
            first = false;
            return Promise.reject(warning('Acme_Customer_Flagged', [1, 2]));
          }
          search.refresh();
          return Promise.resolve();
        },
      };
      const { page } = await open({ customer: { ...CUSTOMER, pageActions: [flag] }, labels: { en: { Acme_Flag: 'Flag' } } });
      const stale = vi.spyOn(TestBed.inject(TmPageState), 'markStale');
      await select(page, 0, 1);

      await run(page, 'Flag');
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Continue');
      await tmSettleUntil(() => document.querySelector('[data-tm-selection-count]') === null, 'the selection clears');
      expect(sends).toEqual([
        { ids: [1, 2], confirmations: [] },
        { ids: [1, 2], confirmations: ['Acme_Customer_Flagged'] },
      ]);
      // The entity's other remembered pages are stale too.
      expect(stale).toHaveBeenCalledWith({ tenantId: TestBed.inject(TmUrls).tenantId(), entity: 'acme.Customer' });
    });

    it.each(['primary', 'menu'] as const)('run a declared %s action through the warnings too, with no rows and the confirmed keys', async (group) => {
      const sends: { readonly ids: readonly unknown[]; readonly confirmations: readonly string[] }[] = [];
      const recount: TmSearchPageActionDeclaration = {
        id: 'acme.customer.recount',
        labelKey: 'Acme_Recount',
        group,
        run: (search, ids, confirmations) => {
          sends.push({ ids, confirmations });
          if (confirmations.length === 0) {
            return Promise.reject(warning('Acme_Customer_Open', [2]));
          }
          search.refresh();
          return Promise.resolve();
        },
      };
      const { api } = await open({ customer: { ...CUSTOMER, pageActions: [recount] }, labels: { en: { Acme_Recount: 'Recount' } } });

      const ended = contexts().invoke('acme.customer.recount', {});
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      expect(document.querySelector('tm-error-dialog-content')).toBeNull();
      // The action names no rows, so none can be left out of it.
      const buttons = [...modals()[0]!.querySelectorAll('button')].map((button) => button.textContent?.trim());
      expect(buttons).not.toContain('Continue without this one');
      await choose('Continue');
      expect(await ended).toEqual({ outcome: 'done' });
      expect(sends).toEqual([
        { ids: [], confirmations: [] },
        { ids: [], confirmations: ['Acme_Customer_Open'] },
      ]);
      await tmSettleUntil(() => settled() && calls(api, 'customers/query').length === 2, 'the action refreshes the page');
      expect(modals()).toHaveLength(0);
    });

    it('change nothing when the user declines the warning of a declared action not over the selection', async () => {
      const recount: TmSearchPageActionDeclaration = { id: 'acme.customer.recount', labelKey: 'Acme_Recount', run: vi.fn(() => Promise.reject(warning('Acme_Customer_Open', [2]))) };
      const { api } = await open({ customer: { ...CUSTOMER, pageActions: [recount] }, labels: { en: { Acme_Recount: 'Recount' } } });

      const ended = contexts().invoke('acme.customer.recount', {});
      await tmSettleUntil(() => modals().length === 1, 'the warning asks');
      await choose('Cancel');
      expect(await ended).toEqual({ outcome: 'cancelled' });
      await tmSettle();
      expect(modals()).toHaveLength(0);
      expect(recount.run).toHaveBeenCalledTimes(1);
      expect(calls(api, 'customers/query')).toHaveLength(1);
    });

    it("hide a declared action over the selection while the grant it requires is missing", async () => {
      const declared = (id: string, labelKey: string, requires: readonly [string, string]): TmSearchPageActionDeclaration => ({
        id,
        labelKey,
        selection: true,
        requires,
        run: () => Promise.resolve(),
      });
      const { page } = await open({
        access: { securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] },
        customer: { ...CUSTOMER, pageActions: [declared('acme.customer.flag', 'Acme_Flag', ['acme.Customer', 'Update']), declared('acme.customer.note', 'Acme_Note', ['acme.Customer', 'Read'])] },
        labels: { en: { Acme_Flag: 'Flag', Acme_Note: 'Note' } },
      });
      await select(page, 0);
      const labels = await (await page.openSelectionActions()).getItemLabels();
      expect(labels).toContain('Note');
      expect(labels).not.toContain('Flag');
    });

    it('change the selection through search.select', async () => {
      const { page } = await open();
      expect(await contexts().invoke('search.select', { ids: [1, 3], mode: 'replace' })).toEqual({ outcome: 'done', data: { selected: 2 } });
      await tmSettle();
      expect(await page.getSelectionText()).toBe('2 items selected');
      await contexts().invoke('search.select', { ids: [1], mode: 'remove' });
      await tmSettle();
      expect(await page.getSelectionText()).toBe('1 item selected');
    });

    it("present the run's failure to load as offline, and free the bar", async () => {
      const load = vi.spyOn(ɵtmSearchBulkRunLoader, 'load').mockRejectedValue(new Error('chunk'));
      onTestFinished(() => load.mockRestore());
      const { page } = await open();
      await select(page, 0);
      expect(await contexts().invoke('search.deactivate', {})).toEqual(expect.objectContaining({ outcome: 'failed' }));
      expect(await page.isSelectionBusy()).toBe(false);
      expect(await page.getSelectionText()).toBe('1 item selected');
    });
  });
});

/**
 * The page-context harness, which reads the routed page's context and invokes its actions.
 *
 * @returns The harness.
 */
function contexts(): TmPageContextHarness {
  return TestBed.inject(TmPageContextHarness);
}
