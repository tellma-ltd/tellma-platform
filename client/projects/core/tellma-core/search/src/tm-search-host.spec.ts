// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
import type { SpyLocation } from '@angular/common/testing';
import { ChangeDetectionStrategy, Component, computed, signal, type Provider, type Type, type WritableSignal } from '@angular/core';
import { manualChangeDetection, TestKey } from '@angular/cdk/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationStart, Router } from '@angular/router';
import {
  TmApiError,
  TmLocalization,
  TmUrls,
  type TmEntityDeclarationInput,
  type TmJson,
  type TmJsonObject,
  type TmQueryRowSet,
  ɵTM_API_UPDATES,
  ɵTmChunkRecovery,
} from '@tellma/core';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { TmFakeApi, TmFakeDiscover, TmPageContextHarness, TmSearchPageHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TM_DEVICE_TIME_ZONE, TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import { TmModal } from '@tellma/core-ui/modal';
import { TmMenuHarness } from '@tellma/core-ui-testing';
import { TM_SEARCH_STRINGS_AR } from '@tellma/locale-ar/search-strings';

import { tmEntityDocs, tmEntityRig, type TmEntityRig, type TmEntityRigOptions } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil, tmWaitUntil, tmSwitchLanguage } from '../../src/routes/tm-app.testing.util';
import { tmUseTokens } from '../../src/routes/tm-axe.testing.util';
import { tmAnimationsEnded, tmGapOf, tmSpaceBetween } from '../../src/routes/tm-layout.testing.util';
import { tmFakeSessionHostProvider, TmFakeSessionHost } from '../../src/session/tm-session.testing.util';
import { TmSearchCell } from './tm-search-cell';
import type { ɵTmSearchFilterPanelsApi } from './tm-search-filters-host';
import { ɵtmSearchChunks } from './tm-search-host';
import { ɵTM_SEARCH_ERROR_VIEWS } from './tm-search-state';
import { ɵTM_SEARCH_BULK_STRINGS_EN } from './tm-search-bulk-strings';
import { ɵTM_SEARCH_COLUMNS_STRINGS_EN } from './tm-search-columns-strings';
import { ɵTM_SEARCH_FILTERS_STRINGS_EN } from './tm-search-filters-strings';
import { ɵTM_SEARCH_PICKER_STRINGS_EN } from './tm-search-picker-strings';
import { ɵTM_SEARCH_DRILL_STRINGS_EN } from './tm-search-drill-strings';
import { ɵTM_SEARCH_STRINGS_EN } from './tm-search-strings';
import { ɵTM_SEARCH_TILES_STRINGS_EN } from './tm-search-tiles-strings';
import { ɵTM_SEARCH_TREE_STRINGS_EN } from './tm-search-tree-strings';
import { TM_TEST_CUSTOMERS, tmSearchTestHash, tmSearchTestReturnLoads } from './tm-search.testing.util';

// The search host over the entity rig's customers, routed at
// /17/customers and read through the fake API: the first load's skeleton
// and the rows that follow, the links, the headers, the order, the paging
// and its history, every state of the results region with the Columns
// button above it, the offline rules, the re-read rule on a language
// switch, the search field (its burst timing, the pending Enter, type-to-
// search, the undo anchor and the paused announcements), the row menu,
// Create, Refresh, the page's context and its page actions, the tiles and
// the view toggle, the page state a return restores from, the tabs in their
// three forms, the column filters, the Filters popup, the error view of a
// control whose code did not load (a module's failure kept over another's,
// and Filters' own load, whose fault past the load shows no view), and the
// strings' Arabic. The page opens
// at `xl` unless a spec names a width, which it can change as a resize
// would.

/** One customer as the fake server holds it, by select term. */
type TmCustomerRow = Readonly<Record<string, TmJson>>;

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
      CreatedAt: '2026-01-15T12:00:00.0000000+00:00',
      CreditLimit: '1000.00',
      IsActive: true,
    };
  });
}

/**
 * The answer of a query over rows: the page the body's skip and take name,
 * each row's terms in the select's order, and the count.
 *
 * @param all - The rows.
 * @param extra - Members beside the rows and the count, such as a capped count.
 * @returns The responder.
 */
function answer(all: readonly TmCustomerRow[], extra: TmJsonObject = {}): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const terms = String(body['select']).split(',');
    const skip = Number(body['skip'] ?? 0);
    const take = Number(body['take'] ?? all.length);
    const rows: TmQueryRowSet = {
      columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
      rows: all.slice(skip, skip + take).map((row) => terms.map((term) => row[term] ?? null)),
    };
    return { rows, count: all.length, ...extra } as unknown as TmJsonObject;
  };
}

/** Customers' search members under test: three columns ordered by code. */
const CUSTOMER: Partial<TmEntityDeclarationInput<'acme.Customer'>> = { columns: ['Code', 'Name', 'Currency'], orderBy: 'Code' };

/** Customers with the active flag shown, a tile, the custom filters (a switch, options, a named switch) and the tabs (all, a leaf, a named filter). */
const DECLARED = {
  columns: ['Code', 'Name', 'Currency', 'IsActive'],
  orderBy: 'Code',
  tile: TM_TEST_CUSTOMERS.tile,
  filters: TM_TEST_CUSTOMERS.filters,
  tabs: TM_TEST_CUSTOMERS.tabs,
} as unknown as Partial<TmEntityDeclarationInput<'acme.Customer'>>;

/** A declared tile body: it prints the id and the code of the row it was handed. */
@Component({ selector: 'tm-test-tile', template: `<span data-tm-test-tile>{{ value() }}:{{ row().get('Code') }}</span>` })
class TmTestTile extends TmSearchCell<number> {}

/** A dialog's body, which a spec opens over the page. */
@Component({ selector: 'tm-test-dialog', template: `<button type="button" class="tm-test-dialog__close">Close</button>` })
class TmTestDialog {}

/** The platform's Mod key, as a keyboard event's modifiers. */
const MOD: KeyboardEventInit = tmIsApplePlatform() ? { metaKey: true } : { ctrlKey: true };

/** Three customers for the tiles: a thumbnail, an image without one, and none; the second is inactive and retail. */
function pictured(): readonly TmCustomerRow[] {
  return customers(3).map((row, index) => ({
    ...row,
    IsActive: index !== 1,
    CustomerType: index === 1 ? 'Retail' : 'wholesale-trade',
    ImageId: index === 2 ? null : 500 + index,
    'Image.Variants': index === 0 ? 'thumb' : '',
    'CreatedBy.IsActive': index === 0,
  }));
}

/** The breakpoints from the narrowest up. */
const WIDTHS: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];

/**
 * Breakpoints that follow a width a spec sets, as a resize would.
 *
 * @param width - The width.
 * @returns The fake.
 */
function breakpoints(width: WritableSignal<TmBreakpoint>): Partial<TmBreakpoints> {
  return { current: width.asReadonly(), atLeast: (at) => computed(() => WIDTHS.indexOf(width()) >= WIDTHS.indexOf(at)) };
}

/** The providers of a page a spec renders without {@link open}: wide, at `xl`, where the grid shows. */
const WIDE: readonly Provider[] = [{ provide: TmBreakpoints, useValue: breakpoints(signal<TmBreakpoint>('xl')) }];

/** Filter panels whose first render faults, past their code's load. */
@Component({ selector: 'tm-test-faulty-panels', changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class TmTestFaultyPanels {
  /** Faults. */
  constructor() {
    throw new Error('The panels faulted.');
  }
}

/**
 * Fails the Filters popup's code's next loads until the test ends.
 *
 * @param errors - What each next load rejects with; a later load loads.
 */
function failFiltersLoads(...errors: Error[]): void {
  const panels = ɵtmSearchChunks.filters;
  ɵtmSearchChunks.filters = (): Promise<Type<ɵTmSearchFilterPanelsApi>> => {
    const error = errors.shift();
    return error === undefined ? panels() : Promise.reject(error);
  };
  onTestFinished(() => {
    ɵtmSearchChunks.filters = panels;
  });
}

/**
 * How many failures the page reported.
 *
 * @param rig - The rig.
 * @returns The count.
 */
function reported(rig: TmEntityRig): number {
  return rig.telemetry.recent().filter((item) => item.name === 'tm.error.captured' && item.props['area'] === 'tm.search').length;
}

/** What a spec opens the page with. */
interface TmOpenOptions extends TmEntityRigOptions {
  /** The rows the server holds; three when omitted. */
  readonly rows?: readonly TmCustomerRow[];
  /** The server's answer, in place of the rows'. */
  readonly respond?: (call: TmFakeApiCall) => unknown;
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
  /** The router's mock location, whose changes tell a push from a replace. */
  readonly location: SpyLocation;
  /** The width the breakpoints report, which a spec sets as a resize would. */
  readonly width: WritableSignal<TmBreakpoint>;
}

/**
 * The rendered search host.
 *
 * @returns Its element, or `null`.
 */
function host(): HTMLElement | null {
  return document.querySelector('tm-search-host');
}

/**
 * Whether the page is settled: rendered, no read runs, and the selection
 * bar, which loads once the first read has answered, has landed where the
 * page has one. A spec's faked clock then measures only what it drives.
 *
 * @returns Whether it is.
 */
function settled(): boolean {
  const page = host();
  const region = page?.querySelector('.tm-search-host__region');
  const bar = page?.querySelector('.tm-search-host__bulk') ?? null;
  return (
    region !== null &&
    region !== undefined &&
    region.getAttribute('aria-busy') !== 'true' &&
    (bar === null || bar.querySelector('tm-search-bulk') !== null)
  );
}

/**
 * The texts of the rendered rows' data cells, row by row.
 *
 * @returns The texts.
 */
function rowTexts(): string[][] {
  const rows = [...(host()?.querySelectorAll('[role="rowgroup"] [role="row"]') ?? [])];
  return rows.map((row) => [...row.querySelectorAll('[role="gridcell"][data-tm-cell]')].map((cell) => (cell.textContent ?? '').trim()));
}

/**
 * The query reads the fake API received.
 *
 * @param api - The fake API.
 * @returns Their bodies, oldest first.
 */
function reads(api: TmFakeApi): TmJsonObject[] {
  return api
    .calls()
    .filter((call) => call.route === 'customers/query')
    .map((call) => call.body as TmJsonObject);
}

/**
 * Opens the customers' search page at a URL and waits for its first read to settle.
 *
 * @param url - The URL, or a function that prints it once the rig's providers are in place.
 * @param options - The rig's options, the rows and the answer.
 * @returns What the spec drives.
 */
async function open(url: string | (() => string) = '/17/customers', options: TmOpenOptions = {}): Promise<TmOpened> {
  const width = signal<TmBreakpoint>(options.width ?? 'xl');
  // A spec's own breakpoints, among its providers, come after these and win.
  const providers = [{ provide: TmBreakpoints, useValue: breakpoints(width) }, ...(options.providers ?? [])];
  const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, ...options, providers });
  rig.api.respond('customers/query', options.respond ?? answer(options.rows ?? customers(3)));
  await rig.router.navigateByUrl(typeof url === 'string' ? url : url());
  await tmSettleUntil(settled, 'the search page settles');
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page, location: TestBed.inject(Location) as SpyLocation, width };
}

/**
 * The Filters popup's Apply, while the popup is open.
 *
 * @returns The button, or `null`.
 */
function applyButton(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-tm-filters-apply]');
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
 * Waits until the results region's error view shows: the error views load with the first error they present.
 */
async function errorViews(): Promise<void> {
  await tmSettleUntil(() => host()?.querySelector('tm-search-state tm-error-state') != null, 'the error views load');
}

/**
 * Waits until the page settles again after a change.
 *
 * @param description - What the spec waits for.
 */
async function resettle(description = 'the search page settles again'): Promise<void> {
  await tmSettleUntil(settled, description);
}

/**
 * The header a grid column of a key shows.
 *
 * @param key - The column's key.
 * @returns The header element.
 */
function header(key: string): HTMLElement {
  return host()!.querySelector<HTMLElement>(`[role="columnheader"][data-key="${key}"]`)!;
}

/**
 * The address the mock location holds.
 *
 * @returns The path with its query.
 */
function address(): string {
  return TestBed.inject(Location).path(true);
}

/**
 * The page-context harness, which reads the routed page's context and invokes its actions.
 *
 * @returns The harness.
 */
function contexts(): TmPageContextHarness {
  return TestBed.inject(TmPageContextHarness);
}

/**
 * The first data cell of a rendered row.
 *
 * @param row - The row's index on screen.
 * @returns The cell.
 */
function cellOf(row: number): HTMLElement {
  return host()!.querySelector<HTMLElement>(`[role="gridcell"][data-tm-cell][data-row="${row}"]`)!;
}

/**
 * Right-clicks an element as the browser does, at a point inside it, and
 * waits for the grid's menu to open.
 *
 * @param rig - The rig, whose fixture the menu renders under.
 * @param target - The element.
 * @returns The open menu.
 */
async function contextMenuOn(rig: TmEntityRig, target: Element): Promise<TmMenuHarness> {
  const { x, y } = target.getBoundingClientRect();
  target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x + 2, clientY: y + 2 }));
  await tmSettleUntil(() => document.querySelector('.tm-menu__panel') !== null, 'the context menu opens');
  return TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmMenuHarness);
}

/** Closes the open menu with Escape, as the user does, and waits for it to go. */
async function closeMenu(): Promise<void> {
  press(document.activeElement!, 'Escape');
  await tmSettleUntil(() => document.querySelector('.tm-menu__panel') === null, 'the context menu closes');
}

/**
 * A `400 query-invalid` with one diagnostic on a clause.
 *
 * @param clause - The clause, such as `filters[0]`.
 * @param start - Where the problem starts in the clause's text.
 * @param length - The problem's length.
 * @returns The error.
 */
function invalid(clause: string, start: number, length: number): TmApiError {
  return new TmApiError({
    kind: 'query-invalid',
    status: 400,
    code: 'query-invalid',
    problem: {
      code: 'query-invalid',
      instance: 'trace-1',
      status: 400,
      errors: [{ code: 'Queryex.UnknownProperty', message: 'Unknown property Bogus.', path: clause }],
      errorDetails: { diagnostics: [{ clause, code: 'Queryex.UnknownProperty', start, length, location: null, arguments: { name: 'Bogus' } }] },
    },
  });
}

/**
 * The answer of a query that searches the rows' names: the rows whose name
 * holds the body's search text, ignoring case, as {@link answer} pages them.
 *
 * @param all - The rows.
 * @returns The responder.
 */
function searched(all: readonly TmCustomerRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const text = String((call.body as TmJsonObject)['search'] ?? '').toLowerCase();
    return answer(all.filter((row) => String(row['Name1']).toLowerCase().includes(text)))(call);
  };
}

/** When each delayed answer of a {@link later} responder falls due on the page's clock, by the call it answers. */
const answersDue = new WeakMap<TmFakeApiCall, number>();

/**
 * A responder that answers after a delay on the page's clock, and notes when
 * each answer falls due, which {@link answered} moves the fake clock to.
 *
 * @param ms - The delay.
 * @param respond - The answer.
 * @returns The responder.
 */
function later(ms: number, respond: (call: TmFakeApiCall) => TmJsonObject): (call: TmFakeApiCall) => Promise<TmJsonObject> {
  return (call) => {
    answersDue.set(call, performance.now() + ms);
    return new Promise((resolve) => setTimeout(() => resolve(respond(call)), ms));
  };
}

/** The browser's own timer, taken before any spec fakes the timers, for an answer that takes real time. */
const realSetTimeout = globalThis.setTimeout;

/**
 * A responder that answers after a delay of real time, which no fake clock
 * moves: a busy machine or a slow chunk, during which the page's clock must
 * stand still.
 *
 * @param ms - The delay, in real milliseconds.
 * @param respond - The answer.
 * @returns The responder.
 */
function slowly(ms: number, respond: (call: TmFakeApiCall) => TmJsonObject): (call: TmFakeApiCall) => Promise<TmJsonObject> {
  return (call) => new Promise((resolve) => realSetTimeout(() => resolve(respond(call)), ms));
}

/**
 * Fakes the page's timers and both its clocks, so a spec counts the
 * milliseconds between keys. `Date` is faked with `performance`: the
 * progress bar's hold reads `TM_NOW`, which is `Date.now()`, and a real
 * `Date` beside fake timers would let real time, which a busy machine
 * stretches, use up the hold.
 */
function fakeClock(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
}

/**
 * Moves the fake clock on and renders.
 *
 * @param ms - How far.
 */
async function step(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  TestBed.tick();
}

/**
 * Waits until a condition holds while the fake clock stands still. Each turn
 * is a zero advance, which yields a real task, so work that ends in real time
 * (a lazily loaded chunk, a browser event) lands, then runs the timers already
 * due and renders. The page's clock moves only where a spec moves it, with
 * {@link step} or {@link answered}, so however many turns a busy machine
 * takes, the page measures the same time.
 *
 * @param condition - What the spec waits for.
 * @param description - What it is, in the error.
 */
async function until(condition: () => boolean, description: string): Promise<void> {
  await tmWaitUntil(condition, () => step(0), description);
}

/**
 * Waits, with the fake clock standing still, until the fake API has received
 * a number of customer reads, then moves the clock on to when the last of
 * them is answered by its {@link later} responder: no further, however long
 * the read took to start in real time.
 *
 * @param api - The fake API.
 * @param count - How many reads, counting the page's first.
 */
async function answered(api: TmFakeApi, count: number): Promise<void> {
  const due = (): number | undefined => {
    const call = api.calls().filter((each) => each.route === 'customers/query')[count - 1];
    return call === undefined ? undefined : answersDue.get(call);
  };
  // The responder runs a microtask after the call, so the due time follows it.
  await until(() => due() !== undefined, `read ${count} is sent to a delayed responder`);
  await step(Math.max(0, due()! - performance.now()));
}

/**
 * The search field's input.
 *
 * @returns The input.
 */
function field(): HTMLInputElement {
  return host()!.querySelector<HTMLInputElement>('[data-tm-search]')!;
}

/**
 * Whether the results region's progress bar shows.
 *
 * @returns Whether it does.
 */
function barShown(): boolean {
  return !host()!.querySelector('tm-progress-bar')!.classList.contains('tm-progress-bar--hidden');
}

/**
 * The abort signal a fake API call was made with.
 *
 * @param call - The call.
 * @returns The signal.
 */
function signalOf(call: TmFakeApiCall): AbortSignal {
  return (call.options as { readonly signal: AbortSignal }).signal;
}

/**
 * Presses a key on an element as the browser dispatches it: a keydown that bubbles, then the keyup.
 *
 * @param target - The element with focus.
 * @param key - The key.
 * @returns Whether the keydown went unhandled (its default was not prevented).
 */
function press(target: Element, key: string): boolean {
  const unhandled = target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
  return unhandled;
}

/**
 * Types a key into the focused search field as the browser does: the
 * keydown, the edit at the caret with its input event, then the keyup.
 *
 * @param key - The key, one character.
 */
function typeKey(key: string): void {
  const input = field();
  const unhandled = input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  if (unhandled) {
    document.execCommand('insertText', false, key);
  }
  input.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));
}

describe('TmSearchHost', () => {
  // The route's code and the chunks a first read loads (its return, and the selection bar, which a settled page
  // waits for) load once up front: each file's first test waits on its page with a 4 s deadline, which a cold fetch
  // of that code from the test server must not spend.
  beforeAll(async () => {
    await Promise.all([import('@tellma/core/search' as string), import('./tm-search-return'), import('./tm-search-bulk-bar')]);
  });

  describe('the first load', () => {
    it('draws skeleton rows under the headers, then the rows the query reads', async () => {
      // The first read waits, so the skeleton shows before the rows land.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, providers: WIDE });
      const respond = answer(customers(3));
      rig.api.respond('customers/query', async (call: TmFakeApiCall) => {
        await held;
        return respond(call);
      });
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => host()?.querySelector('[data-tm-skeleton]') != null, 'the skeleton shows');
      expect(host()!.querySelector('.tm-search-host__region')!.getAttribute('aria-busy')).toBe('true');
      expect(host()!.querySelector('[data-tm-columns]')).not.toBeNull();

      release();
      await resettle();
      const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
      expect(await page.isFirstLoad()).toBe(false);
      expect(await page.getTitle()).toBe('Customers');
      expect(await (await page.getGrid())!.getHeaderTexts()).toEqual(['Code', 'Name', 'Currency']);
      expect(rowTexts()).toEqual([
        ['C-001', 'Customer 1', 'SAR'],
        ['C-002', 'Customer 2', 'SAR'],
        ['C-003', 'Customer 3', 'SAR'],
      ]);
      expect(reads(rig.api)).toEqual([
        expect.objectContaining({
          select: 'Id,Code,Name1,Currency.Id,Currency.Code,ImageId,Image.Variants,IsActive',
          orderBy: 'Code',
          skip: 0,
          take: 50,
          includeCount: true,
        }),
      ]);
    });

    it('renders Refresh and the pager, and the end slot that holds them, only once the first read answers', async () => {
      // The first read waits, so the trailing group is seen while the total is unknown.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, providers: WIDE });
      const respond = answer(customers(3));
      rig.api.respond('customers/query', async (call: TmFakeApiCall) => {
        await held;
        return respond(call);
      });
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => host()?.querySelector('[data-tm-skeleton]') != null, 'the skeleton shows');
      // The toolbar's end slot draws no box while it is empty, so its arrival moves nothing.
      const end = (): HTMLElement => host()!.querySelector<HTMLElement>('.tm-page-header__toolbar .tm-page-header__end')!;
      expect(host()!.querySelector('[data-tm-refresh]')).toBeNull();
      expect(host()!.querySelector('tm-pager')).toBeNull();
      expect(getComputedStyle(end()).display).toBe('none');

      release();
      await resettle();
      expect(host()!.querySelector('[data-tm-refresh]')).not.toBeNull();
      expect(host()!.querySelector('tm-pager')).not.toBeNull();
      expect(getComputedStyle(end()).display).toBe('flex');
    });

    it('links the first shown column of the display name to the row’s details page, and opens a row there with its way back', async () => {
      const { page, location } = await open();
      const links = host()!.querySelectorAll<HTMLAnchorElement>('a.tm-search-host__link');
      // The code prefixes the customers' display name, so its column holds the link.
      expect([...links].map((link) => [link.getAttribute('href'), link.textContent?.trim()])[0]).toEqual(['/17/customers/1', 'C-001']);
      expect(host()!.querySelectorAll('[role="gridcell"] a.tm-search-host__link')).toHaveLength(3);

      await (await page.getGrid())!.activateRow(1);
      await tmSettleUntil(() => address() === '/17/customers/2', 'the second row opens');
      expect(location.getState()).toEqual(expect.objectContaining({ tmFrom: '/17/customers', tmPage: 1 }));
    });

    describe("the details page's pager", () => {
      /** Whether a details page was up at each load of the pager's code, in order. */
      let loads: boolean[];

      /** Whether the pager's code fails to load. */
      let fails: boolean;

      beforeEach(async () => {
        loads = [];
        fails = false;
        const { ɵtmDetailsPagingLoader: loader } = await import('@tellma/core/details');
        const { load } = loader;
        loader.load = () => {
          loads.push(document.querySelector('tm-details-host') !== null);
          return fails ? Promise.reject(new Error('The chunk failed to load.')) : load();
        };
        onTestFinished(() => void (loader.load = load));
      });

      it.each([
        ['the open action', async () => void (await TestBed.inject(TmPageContextHarness).invoke('search.open', { id: 2 }))],
        ["a click on the row's link", () => host()!.querySelectorAll<HTMLAnchorElement>('a.tm-search-host__link')[1]!.click()],
      ])('starts loading as a row opens by %s, beside the navigation', async (_, act) => {
        await open();
        await tmSearchTestReturnLoads();
        expect(loads).toEqual([]);
        await act();
        await tmSettleUntil(() => address() === '/17/customers/2' && loads.length > 0, 'the second row opens');
        // The search page started it: no details page was up yet.
        expect(loads[0]).toBe(false);
      });

      it('does not load as a declared row link opens', async () => {
        await open('/17/customers', { customer: { ...CUSTOMER, rowLink: () => '/17/currencies' } });
        await tmSearchTestReturnLoads();
        host()!.querySelector<HTMLAnchorElement>('a.tm-search-host__link')!.click();
        await tmSettleUntil(() => address() === '/17/currencies', 'the declared link opens');
        expect(loads).toEqual([]);
      });

      it('does not load for a row the middle button opens in a new tab', async () => {
        await open();
        await tmSearchTestReturnLoads();
        host()!
          .querySelector('a.tm-search-host__link')!
          .dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }));
        await tmSettle();
        expect([address(), loads]).toEqual(['/17/customers', []]);
      });

      it('leaves the row opening when the load fails', async () => {
        fails = true;
        await open();
        await tmSearchTestReturnLoads();
        await TestBed.inject(TmPageContextHarness).invoke('search.open', { id: 2 });
        await tmSettleUntil(() => address() === '/17/customers/2' && loads.length > 0, 'the second row opens');
      });
    });

    it('preloads the target of a row under the pointer and of the highlighted row, and the create page', async () => {
      const preload = vi.spyOn(TmUrls.prototype, 'preload');
      onTestFinished(() => preload.mockRestore());
      const { page } = await open();
      expect(preload).toHaveBeenCalledWith('/17/customers/new');
      host()!
        .querySelectorAll<HTMLElement>('[role="rowgroup"] [role="row"]')[2]!
        .querySelector('[role="gridcell"]')!
        .dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
      expect(preload).toHaveBeenCalledWith('/17/customers/3');
      preload.mockClear();
      await (await page.getGrid())!.pressKeys(TestKey.DOWN_ARROW);
      await tmSettle();
      expect(preload.mock.calls.some(([url]) => /^\/17\/customers\/[12]$/.test(url))).toBe(true);
    });

    it('remembers the display names the rows carry, and reports the read’s timing', async () => {
      const { rig } = await open();
      expect(rig.names.label('acme.Customer', 2)()).toContain('Customer 2');
      const timing = rig.telemetry.recent().find((item) => item.name === 'tm.search.query');
      expect(timing?.props).toEqual(expect.objectContaining({ source: 'load', view: 'grid', tree: 'none', outcome: 'ok' }));
    });

    it('replaces the address with the canonical URL', async () => {
      const { location } = await open('/17/customers?page=1');
      expect(address()).toBe('/17/customers');
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers');
    });
  });

  describe('headers', () => {
    it("label an instant column with the zone while the tenant's differs from the device's", async () => {
      const zone = (device: string): Provider => ({ provide: TM_DEVICE_TIME_ZONE, useValue: signal(device) });
      await open('/17/customers', { customer: { columns: ['Code', 'CreatedAt'] }, providers: [zone('UTC')] });
      expect(header('CreatedAt').textContent).toContain('(GMT+3)');
      expect(header('Code').textContent).not.toContain('GMT');
    });

    it('offer no sort and no filter on a column declared not queryable', async () => {
      await open('/17/customers', { customer: { columns: ['Code', { path: 'CustomerType', queryable: false }] } });
      expect(header('Code').classList).toContain('tm-grid__colhdr--sortable');
      expect(header('Code').querySelector('[data-tm-filter]')).not.toBeNull();
      expect(header('CustomerType').classList).not.toContain('tm-grid__colhdr--sortable');
      expect(header('CustomerType').hasAttribute('aria-sort')).toBe(false);
      expect(header('CustomerType').querySelector('[data-tm-filter]')).toBeNull();
    });

    it('show no zone while the zones agree', async () => {
      const zone: Provider = { provide: TM_DEVICE_TIME_ZONE, useValue: signal('Asia/Riyadh') };
      await open('/17/customers', { customer: { columns: ['Code', 'CreatedAt'] }, providers: [zone] });
      expect(header('CreatedAt').textContent).not.toContain('GMT');
    });
  });

  describe('order', () => {
    it('cycles a header through ascending, descending and the default order, replacing the address', async () => {
      const { api, page, location } = await open();
      const grid = (await page.getGrid())!;
      const name = Number(header('Name').getAttribute('data-col'));
      await grid.clickColumnHeader(name);
      await resettle();
      expect(await grid.getSort()).toEqual({ key: 'Name', direction: 'asc' });
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers?order=Name');

      await grid.clickColumnHeader(name);
      await resettle();
      expect(await grid.getSort()).toEqual({ key: 'Name', direction: 'desc' });
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers?order=Name:desc');

      await grid.clickColumnHeader(name);
      await resettle();
      expect(address()).toBe('/17/customers');
      expect(reads(api).map((body) => body['orderBy'])).toEqual(['Code', 'Name1', 'Name1 desc', 'Code']);
    });
  });

  describe('paging', () => {
    it('pushes a history entry per page, and reads that page', async () => {
      const { api, page, location } = await open('/17/customers', { rows: customers(120) });
      const pager = await page.getPager();
      expect(await pager.getStatusText()).toContain('120');
      await pager.next();
      await resettle();
      expect(location.urlChanges.at(-1)).toBe('/17/customers?page=2');
      expect(reads(api).at(-1)).toEqual(expect.objectContaining({ skip: 50, take: 50 }));
      expect(rowTexts()[0]?.[0]).toBe('C-051');
    });

    it('follows Back to the page before', async () => {
      const { page, location } = await open('/17/customers', { rows: customers(120) });
      await (await page.getPager()).next();
      await resettle();
      expect(rowTexts()[0]?.[0]).toBe('C-051');
      // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
      TestBed.inject(Router).setUpLocationChangeListener();
      location.back();
      await tmSettleUntil(() => rowTexts()[0]?.[0] === 'C-001', 'the first page shows again');
      expect(address()).toBe('/17/customers');
    });

    it('shows a capped count as a lower bound', async () => {
      const { page } = await open('/17/customers', { rows: customers(60), respond: answer(customers(60), { count: 10_000, countCapped: true }) });
      expect(await (await page.getPager()).getStatusText()).toContain('+');
    });

    it('stops at the last page the server’s window reaches', async () => {
      const { page } = await open('/17/customers?page=2000', { respond: answer(customers(100_050), {}) });
      expect(await (await page.getPager()).isNextDisabled()).toBe(true);
    });

    it('loads the first page instead when the server refuses one past its window', async () => {
      let first = true;
      const respond = answer(customers(3));
      const { api, location } = await open('/17/customers?page=3', {
        respond: (call) => {
          if (first) {
            first = false;
            throw new TmApiError({ kind: 'limit', status: 413, code: 'limit' });
          }
          return respond(call);
        },
      });
      expect(address()).toBe('/17/customers');
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers');
      expect(reads(api).map((body) => body['skip'])).toEqual([100, 0]);
    });

    it('loads the last page with rows instead of one past the end of them', async () => {
      const { api, location, page } = await open('/17/customers?page=9', { respond: answer(customers(120)) });
      expect(address()).toBe('/17/customers?page=3');
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers?page=3');
      expect(reads(api).map((body) => body['skip'])).toEqual([400, 100]);
      expect(rowTexts()[0]?.[0]).toBe('C-101');
      expect(await page.getStateHeading()).toBeNull();
    });

    it('loads the first page for one past the end of a single page of rows', async () => {
      const { api, location } = await open('/17/customers?page=4', { respond: answer(customers(3)) });
      expect(address()).toBe('/17/customers');
      expect(location.urlChanges.at(-1)).toBe('replace: /17/customers');
      expect(reads(api).map((body) => body['skip'])).toEqual([150, 0]);
      expect(rowTexts().length).toBe(3);
    });
  });

  describe('states', () => {
    it('offer the first record when the entity has none', async () => {
      const { page } = await open('/17/customers', { rows: [] });
      expect(await page.getStateHeading()).toBe('Nothing here yet');
      expect(await (await page.getState())?.getDetail()).toBe('Add one to get started.');
      expect(await page.getStateActions()).toEqual(['New customer']);
      expect(await page.hasColumnsButton()).toBe(true);
    });

    it("say where the rows come from when the entity's declaration names it, in the generic invitation's place", async () => {
      const { page } = await open('/17/customers', {
        rows: [],
        customer: { ...CUSTOMER, emptyKey: 'Acme_Customer_Empty' },
        labels: { en: { Acme_Customer_Empty: 'Customers the sales team adds appear here.' } },
      });
      expect(await page.getStateHeading()).toBe('Nothing here yet');
      expect(await (await page.getState())?.getDetail()).toBe('Customers the sales team adds appear here.');
    });

    it("say the shown tab's own line when its declaration names one, in the entity's place", async () => {
      const tabs = DECLARED.tabs!.map((tab) => (tab.key === 'open' ? { ...tab, emptyKey: 'Acme_Customer_EmptyOpen' } : tab));
      const labels = { en: { Acme_Customer_Empty: 'Customers the sales team adds appear here.', Acme_Customer_EmptyOpen: 'No customer has credit yet.' } };
      const customer = { ...DECLARED, emptyKey: 'Acme_Customer_Empty', tabs } as Partial<TmEntityDeclarationInput<'acme.Customer'>>;
      const { page } = await open('/17/customers?tab=open', { rows: [], customer, labels });
      expect(await (await page.getState())?.getDetail()).toBe('No customer has credit yet.');
    });

    it('offer to clear the search when nothing matches it', async () => {
      const { page } = await open('/17/customers?q=zzz', { rows: [] });
      expect(await page.getStateHeading()).toBe('No matches');
      expect(await page.getStateActions()).toEqual(['Clear search']);
      expect(await page.hasColumnsButton()).toBe(true);
      await page.clickStateAction('Clear search');
      await resettle();
      expect(address()).toBe('/17/customers');
    });

    it('offer to clear the filters when nothing matches them', async () => {
      const { page } = await open(() => '/17/customers' + tmSearchTestHash('CreditLimit > 0'), { rows: [] });
      expect(await page.getStateHeading()).toBe('No matches');
      expect(await page.getStateActions()).toEqual(['Clear filters']);
    });

    it('offer to clear the filters when nothing matches with inactive rows included', async () => {
      const { page } = await open('/17/customers?inactive=1', { rows: [] });
      expect(await page.getStateHeading()).toBe('No matches');
      expect(await page.getStateActions()).toEqual(['Clear filters']);
    });

    it("show an invalid filter's first diagnostic and the code it points at", async () => {
      const { page } = await open(() => '/17/customers' + tmSearchTestHash('Bogus > 0'), {
        respond: () => {
          throw invalid('filters[0]', 0, 5);
        },
      });
      expect(await page.getStateHeading()).toBe('This filter expression is not valid');
      expect(await page.getStateToken()).toBe('Bogus');
      expect(await page.hasColumnsButton()).toBe(true);
    });

    it('show a calculation that fails for some rows, and why', async () => {
      const { page } = await open('/17/customers', {
        respond: () => {
          throw new TmApiError({
            kind: 'validation',
            status: 422,
            code: 'Query.ArithmeticFailed',
            problem: {
              code: 'Query.ArithmeticFailed',
              instance: 'trace-1',
              status: 422,
              errors: [{ code: 'Query.ArithmeticFailed', arguments: { reason: 'divide-by-zero' } }],
            },
          });
        },
      });
      expect(await page.getStateHeading()).toBe("A column or filter can't be calculated for some rows");
      expect(await (await page.getState())!.getDetail()).toContain('It divides by zero.');
      expect(await page.hasColumnsButton()).toBe(true);
    });

    it("show any other failure's error view, whose Try again reads again and keeps the view until it lands", async () => {
      let fail = true;
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const respond = answer(customers(2));
      const { api, page } = await open('/17/customers', {
        respond: async (call) => {
          if (fail) {
            throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
          }
          await held;
          return respond(call);
        },
      });
      await errorViews();
      expect(await page.getStateHeading()).not.toBeNull();
      expect(await page.hasColumnsButton()).toBe(true);
      const retry = (await page.getStateActions()).find((label) => /try again/i.test(label))!;
      fail = false;
      // Clicked on the element itself: a harness would wait for the read it starts.
      host()!
        .querySelectorAll<HTMLElement>('tm-search-state button')
        .forEach((button) => button.textContent?.trim() === retry && button.click());
      await tmSettleUntil(() => !settled(), 'the retry reads');
      expect(host()!.querySelector('tm-search-state')).not.toBeNull();
      release();
      await resettle();
      expect(rowTexts()).toHaveLength(2);
      expect(reads(api)).toHaveLength(2);
    });

    it("show a line of their own with Try again while the error views can't load", async () => {
      let fail = true;
      const respond = answer(customers(2));
      const { api, page } = await open('/17/customers', {
        // The error views' chunk fails to load, as offline or after a deploy removed it.
        providers: [{ provide: ɵTM_SEARCH_ERROR_VIEWS, useValue: () => Promise.reject(new Error('chunk load failed')) }],
        respond: (call) => {
          if (fail) {
            throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
          }
          return respond(call);
        },
      });
      await tmSettleUntil(() => host()?.querySelector('.tm-search-state__failed') != null, 'the fallback line shows');
      const line = host()!.querySelector<HTMLElement>('.tm-search-state__failed')!;
      expect(line.textContent).toContain("The results couldn't be loaded.");
      expect(host()!.querySelector('tm-search-state tm-error-state')).toBeNull();
      expect(await page.hasColumnsButton()).toBe(true);
      fail = false;
      line.querySelector<HTMLElement>('button')!.click();
      await tmSettleUntil(() => rowTexts().length === 2, 'Try again reads the rows');
      expect(reads(api)).toHaveLength(2);
    });

    it("hand the error views' lost module to the recovery reload, then load the document again from their line's Try again, or keep the line while the browser is offline", async () => {
      const browser = new TmFakeSessionHost();
      const failed = new TypeError('Failed to fetch dynamically imported module: /chunk-errors.js');
      // A recovery that declines, recording what it was asked.
      const reload = vi.fn(() => false);
      const { api } = await open('/17/customers', {
        providers: [
          { provide: ɵTM_SEARCH_ERROR_VIEWS, useValue: () => Promise.reject(failed) },
          tmFakeSessionHostProvider(browser),
          { provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } },
        ],
        respond: () => {
          throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
        },
      });
      await tmSettleUntil(() => host()?.querySelector('.tm-search-state__failed') != null, 'the fallback line shows');
      await tmSettleUntil(() => reload.mock.calls.length > 0, 'the recovery is asked');
      expect(reload).toHaveBeenCalledExactlyOnceWith(failed, 'lazy');
      const said = vi.spyOn(TestBed.inject(LiveAnnouncer), 'announce');
      const button = (): HTMLElement => host()!.querySelector<HTMLElement>('.tm-search-state__failed button')!;

      // --- Offline: the line stays, nothing is read, and the app says it is offline ---
      const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      try {
        button().click();
        await tmSettle();
      } finally {
        offline.mockRestore();
      }
      expect([browser.reloads, reads(api).length]).toEqual([0, 1]);
      expect(said).toHaveBeenCalledWith("You're offline");

      // --- Online: the document loads again, with no read in this one ---
      button().click();
      await tmSettle();
      expect([browser.reloads, reads(api).length]).toEqual([1, 1]);
    });

    it("show that a drill-through list's link has no valid filter, say so once, and read nothing", async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await open('/17/list/customers');
      expect(await page.getStateHeading()).toBe("This link's filter is not valid");
      expect(reads(api)).toEqual([]);
      expect(announce.mock.calls).toEqual([["This link's filter is not valid", 'polite']]);
    });

    it('keep an empty answer’s state, and say nothing, while the read for new keys runs', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { api, page } = await open('/17/customers?q=zzz', { rows: [] });
      expect(await page.getStateHeading()).toBe('No matches');
      fakeClock();
      api.respond('customers/query', later(3000, answer(customers(2))));
      announce.mockClear();
      const shown = host()!.querySelector('tm-search-state tm-empty-state');
      field().focus();
      typeKey('y');
      typeKey('x');
      await step(1500);
      // The held answer's state stays, marked busy, and nothing is said before the next answer lands.
      expect(settled()).toBe(false);
      expect(host()!.querySelector('tm-search-state tm-empty-state')).toBe(shown);
      expect(announce).not.toHaveBeenCalled();
      // The page's read, the leading edge's "zzzy" and the trailing edge's "zzzyx".
      await answered(api, 3);
      await until(() => rowTexts().length === 2 && settled(), 'the answer for "zzzyx" lands');
      await step(600);
      expect(announce.mock.calls).toEqual([['2 results', 'polite']]);
    });

    it('keep the no-data state with its Create until the answer for a new key lands, then say the new state once', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { api, page } = await open('/17/customers', { rows: [] });
      expect(await page.getStateHeading()).toBe('Nothing here yet');
      fakeClock();
      api.respond('customers/query', later(3000, answer([])));
      announce.mockClear();
      field().focus();
      typeKey('a');
      await step(1500);
      const state = (): string => host()!.querySelector('tm-search-state')?.textContent ?? '';
      expect(settled()).toBe(false);
      expect(state()).toContain('Nothing here yet');
      expect(state()).toContain('New customer');
      expect(announce).not.toHaveBeenCalled();
      await answered(api, 2);
      await until(settled, 'the answer for "a" lands');
      expect(state()).toContain('No matches');
      expect(state()).toContain('Clear search');
      await step(600);
      expect(announce.mock.calls).toEqual([['No matches. Clear the filters or widen the search.', 'polite']]);
      await step(1000);
      expect(announce).toHaveBeenCalledTimes(1);
    });

    it("keep a failed read's error view, and say nothing, while the read for new keys runs", async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { api } = await open('/17/customers', {
        respond: () => {
          throw new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-9' });
        },
      });
      await errorViews();
      const view = host()!.querySelector('tm-search-state tm-error-state');
      fakeClock();
      api.respond('customers/query', later(3000, answer(customers(2))));
      announce.mockClear();
      field().focus();
      typeKey('a');
      typeKey('b');
      await step(1500);
      // The same view stays: it is not torn down and built again, nor said again, per key.
      expect(host()!.querySelector('tm-search-state tm-error-state')).toBe(view);
      expect(announce).not.toHaveBeenCalled();
      // The page's failed read, the leading edge's "a" and the trailing edge's "ab".
      await answered(api, 3);
      await until(() => rowTexts().length === 2 && settled(), 'the answer for "ab" lands');
    });
  });

  describe('offline', () => {
    it('empties the region for a changed query read offline', async () => {
      const { api, page } = await open();
      api.respond('customers/query', () => {
        throw new TmApiError({ kind: 'offline' });
      });
      await contexts().invoke('search.query', { q: 'acme' });
      await resettle();
      expect(rowTexts()).toEqual([]);
      await errorViews();
      expect(await page.getStateHeading()).not.toBeNull();
      // The page reads again by itself once back online, so its view may promise it.
      expect(document.querySelector('tm-search-state')!.textContent).toContain("Check your connection. We'll keep trying.");
      expect(await page.hasColumnsButton()).toBe(true);
    });

    it('keeps the rows through an offline Refresh, and reads again once the API is back', async () => {
      const { api, page } = await open();
      api.respond('customers/query', () => {
        throw new TmApiError({ kind: 'offline' });
      });
      api.setOnline(false);
      await page.refresh();
      await resettle();
      expect(rowTexts()).toHaveLength(3);
      expect(await page.getStateHeading()).toBeNull();
      expect(await page.hasColumnsButton()).toBe(true);

      api.respond('customers/query', answer(customers(4)));
      api.setOnline(true);
      await tmSettleUntil(() => rowTexts().length === 4, 'the reconnect reads again');
      expect(reads(api)).toHaveLength(3);
    });

    it('empties the region for a column added back while offline', async () => {
      const { api, page, rig } = await open('/17/customers?cols=Code,Name');
      expect(header('Currency')).toBeNull();
      api.respond('customers/query', () => {
        throw new TmApiError({ kind: 'offline' });
      });
      api.setOnline(false);
      // The Customers nav item opens the default columns, whose Currency the held rows lack.
      await rig.router.navigateByUrl('/17/customers');
      await resettle();
      expect(reads(api)).toHaveLength(2);
      expect(rowTexts()).toEqual([]);
      await errorViews();
      expect(await page.getStateHeading()).not.toBeNull();
    });
  });

  describe('reads', () => {
    it('abort the read a newer query supersedes', async () => {
      const { api } = await open();
      api.respond('customers/query', () => new Promise<never>(() => undefined));
      void contexts().invoke('search.query', { q: 'a' });
      await tmSettle();
      void contexts().invoke('search.query', { q: 'ab' });
      await tmSettle();
      const [, first, second] = api.calls().filter((call) => call.route === 'customers/query');
      expect((first!.options as { readonly signal: AbortSignal }).signal.aborted).toBe(true);
      expect((second!.options as { readonly signal: AbortSignal }).signal.aborted).toBe(false);
    });

    it('read nothing when a column is removed', async () => {
      const { api, rig } = await open();
      expect(header('Currency')).not.toBeNull();
      await rig.router.navigateByUrl('/17/customers?cols=Code,Name');
      await resettle();
      await tmSettle();
      expect(header('Currency')).toBeNull();
      expect(rowTexts()[0]).toHaveLength(2);
      expect(reads(api)).toHaveLength(1);
    });

    it('read again on Refresh, as a refresh', async () => {
      const { api, page, rig } = await open();
      await page.refresh();
      await resettle();
      expect(reads(api)).toHaveLength(2);
      expect(reads(api)[1]).toEqual(reads(api)[0]);
      const sources = rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.search.query')
        .map((item) => item.props['source']);
      expect(sources).toEqual(['load', 'refresh']);
    });

    it('read once on a switch to Arabic under a text order on a tenant of English and Arabic', async () => {
      const { api } = await open('/17/customers?order=Name', { languages: 2 });
      TestBed.inject(TmLocalization).setLanguage('ar');
      await tmSettleUntil(() => reads(api).length === 2 && settled(), 'the switch reads again');
      await tmSettle();
      expect(reads(api)).toHaveLength(2);
      expect(reads(api)[1]!['orderBy']).not.toBe(reads(api)[0]!['orderBy']);
    });

    it('read nothing on a switch under the order of a navigation whose display is a scalar', async () => {
      const { api } = await open('/17/customers?order=Currency', { languages: 2 });
      await tmSwitchLanguage('ar');
      await resettle();
      expect(reads(api)).toHaveLength(1);
    });

    it('read once on each switch of slot under rows the server marked localized, whatever the order', async () => {
      const { api } = await open('/17/customers?order=Currency', { languages: 2, respond: answer(customers(3), { localized: true }) });
      const localization = TestBed.inject(TmLocalization);
      localization.setLanguage('ar');
      await tmSettleUntil(() => reads(api).length === 2 && settled(), 'the switch reads again');
      await tmSettle();
      expect(reads(api)).toHaveLength(2);
      // The same body: the language travels in the request's header.
      expect(reads(api)[1]).toEqual(reads(api)[0]);

      // The way back reads too, and its answer is not localized: the next switch reads nothing.
      api.respond('customers/query', answer(customers(3)));
      localization.setLanguage('en');
      await tmSettleUntil(() => reads(api).length === 3 && settled(), 'the switch back reads again');
      await tmSwitchLanguage('ar');
      await resettle();
      expect(reads(api)).toHaveLength(3);
    });

    it('read again when the language moved while a localized answer was on its way', async () => {
      let answered: (() => void) | undefined;
      const { api, page } = await open('/17/customers?order=Currency', { languages: 2 });
      const localized = answer(customers(3), { localized: true });
      api.respond('customers/query', (call: TmFakeApiCall) => new Promise<TmJsonObject>((resolve) => (answered = () => resolve(localized(call)))));
      // The click resolves once the page is stable, which waits for the held answer.
      const refreshed = page.refresh();
      await tmSettleUntil(() => answered !== undefined, 'the refresh reads');
      await tmSwitchLanguage('ar');
      expect(reads(api)).toHaveLength(2);
      api.respond('customers/query', localized);
      answered!();
      await tmSettleUntil(() => reads(api).length === 3 && settled(), 'the late answer is read again in Arabic');
      await refreshed;
    });

    it('read once when a permissions move re-grants a column, and nothing when a move changes no request', async () => {
      const reader = { isSystem: false, securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] };
      // A currency's creation time is outside what a customer's read projects of its currency.
      const { api, rig } = await open('/17/customers', { access: reader, customer: { ...CUSTOMER, columns: ['Code', 'Name', 'Currency.CreatedAt'] } });
      expect(reads(api)[0]!['select']).not.toContain('Currency.CreatedAt');
      // The default as the user may read it leaves the columns out of the address.
      expect(address()).toBe('/17/customers');

      // The same access under a new tag rebuilds the same request.
      await rig.move({ ...rig.docs, me: { ...rig.docs.me, access: { ...rig.docs.me.access, tag: 'A2' } } });
      await resettle();
      expect(reads(api)).toHaveLength(1);

      // The currencies' read reaches the column again, whose term the select gains.
      const granted = [...reader.securables, { resource: 'acme.Currency', action: 'Read', hasFilter: false, hasDirectGrant: true }];
      await rig.move({ ...rig.docs, me: { ...rig.docs.me, access: { ...rig.docs.me.access, tag: 'A3', securables: granted } } });
      await tmSettleUntil(() => reads(api).length === 2 && settled(), 'the re-grant reads again');
      expect(reads(api)[1]!['select']).toContain('Currency.CreatedAt');
    });

    it('read nothing on a switch on a tenant of one language', async () => {
      // The user's Arabic is not the tenant's, so both languages read its one slot.
      const { api } = await open('/17/customers?order=Name', { language: 'ar' });
      await tmSwitchLanguage('en');
      await resettle();
      expect(reads(api)).toHaveLength(1);
    });
  });

  describe('announcements', () => {
    it('announce the count of a settled result', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      await open();
      expect(announce).toHaveBeenCalledWith('3 results', 'polite');
    });

    it('announce a capped count as a lower bound', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      await open('/17/customers', { respond: answer(customers(60), { count: 10_000, countCapped: true }) });
      expect(announce).toHaveBeenCalledWith(expect.stringMatching(/^10,?000\+ results$/), 'polite');
    });

    it('announce that the rows on screen were kept through an offline read', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await open();
      api.respond('customers/query', () => {
        throw new TmApiError({ kind: 'offline' });
      });
      api.setOnline(false);
      announce.mockClear();
      await page.refresh();
      await resettle();
      expect(announce).toHaveBeenCalledWith("You're offline", 'polite');
      expect(announce.mock.calls.some(([message]) => /results/.test(String(message)))).toBe(false);
    });
  });

  describe('the search field', () => {
    // The field's keys run on the fake clock where a spec counts the
    // milliseconds between them; the page opens on the real one first.
    afterEach(() => vi.useRealTimers());

    it('names itself, ties itself to the title and the results, and caps its text', async () => {
      const { page } = await open('/17/customers?q=Customer');
      const input = field();
      expect(await page.getSearchText()).toBe('Customer');
      expect(await page.getSearchPlaceholder()).toBe('Search');
      expect(input.getAttribute('aria-label')).toBe('Search');
      expect(input.getAttribute('type')).toBe('search');
      expect(input.hasAttribute('dir')).toBe(false);
      expect(input.maxLength).toBe(200);
      // The description reads the page's title, then how to move through the results.
      const [title, hint] = input.getAttribute('aria-describedby')!.split(' ');
      expect(document.getElementById(title!)!.textContent!.trim()).toBe('Customers');
      expect(document.getElementById(hint!)!.textContent!.trim()).toBe('Arrow keys move through the results. Enter opens one.');
      // The field drives the grid's highlight, which it names as its active descendant.
      expect(document.getElementById(input.getAttribute('aria-controls')!)?.getAttribute('role')).toBe('grid');
      input.focus();
      press(input, 'ArrowDown');
      await tmSettle();
      const active = input.getAttribute('aria-activedescendant');
      expect(active).not.toBeNull();
      expect(host()!.querySelector(`[id="${active}"]`)).not.toBeNull();
      expect(await page.isClearSearchShown()).toBe(true);
    });

    it('reads twice for five keys typed 30 ms apart, aborting the first read, with the bar on from the first key', async () => {
      const { api } = await open();
      fakeClock();
      api.respond('customers/query', later(200, searched(customers(3))));
      field().focus();
      const keys = ['m', 'e', 'r', ' ', '1'];
      for (const [index, key] of keys.entries()) {
        if (index > 0) {
          await step(30);
        }
        typeKey(key);
        TestBed.tick();
        // The bar shows from the first key and stays through the burst: the rows on screen answer another text.
        expect(barShown()).toBe(true);
      }
      // The burst's trailing edge reads the whole text and aborts the leading edge's read, which still runs.
      await step(50);
      const calls = api.calls().filter((call) => call.route === 'customers/query');
      expect(calls.map((call) => (call.body as TmJsonObject)['search'] ?? null)).toEqual([null, 'm', 'mer 1']);
      expect(signalOf(calls[1]!).aborted).toBe(true);
      expect(signalOf(calls[2]!).aborted).toBe(false);
      expect(barShown()).toBe(true);
      await answered(api, 3);
      await until(() => rowTexts().length === 1, 'the result for the whole text lands');
      expect(rowTexts()[0]![1]).toBe('Customer 1');
      // The result landed with focus in the field: its first row is highlighted.
      expect(field().getAttribute('aria-activedescendant')).not.toBeNull();
    });

    it('holds the bar for at least its minimum time when the result lands at once, however long that takes in real time', async () => {
      const { api } = await open();
      fakeClock();
      // The answer takes 200 ms of real time and none on the page's clock: a wait that moved the
      // clock per turn, or a hold measured on a real clock, would spend the hold before it lands.
      api.respond('customers/query', slowly(200, searched(customers(3))));
      field().focus();
      typeKey('2');
      TestBed.tick();
      expect(barShown()).toBe(true);
      await until(() => rowTexts().length === 1, 'the result lands');
      await step(100);
      expect(barShown()).toBe(true);
      await step(200);
      expect(barShown()).toBe(false);
    });

    it('opens the first row of the result for the field’s text on an Enter that comes before it', async () => {
      const { api, rig, location } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('r');
      await step(10);
      typeKey(' ');
      typeKey('3');
      press(field(), 'Enter');
      // The page's read, the leading edge's "r" and the "r 3" the Enter flushes.
      await answered(api, 3);
      await until(() => address() === '/17/customers/3', 'the pending Enter opens the first row of the result for "r 3"');
      expect(location.getState()).toEqual(expect.objectContaining({ tmFrom: '/17/customers', tmPage: 1 }));
      expect(rig.telemetry.recent().find((item) => item.name === 'tm.search.open')?.props).toEqual({ via: 'pending', newTab: false });
    });

    it('opens the highlighted row on Enter over a fresh result', async () => {
      const { page } = await open();
      field().focus();
      press(field(), 'ArrowDown');
      press(field(), 'ArrowDown');
      await tmSettle();
      const active = await (await page.getGrid())!.getActiveRowIndex();
      expect(active).not.toBeNull();
      press(field(), 'Enter');
      await tmSettleUntil(() => address() === `/17/customers/${active! + 1}`, 'Enter opens the highlighted row');
    });

    it('disarms a pending Enter on a pointer press and on another key', async () => {
      const { api } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('2');
      press(field(), 'Enter');
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await answered(api, 2);
      await until(() => rowTexts().length === 1, 'the result for "2" lands');
      await step(50);
      expect(address()).toBe('/17/customers?q=2');

      typeKey('2');
      press(field(), 'Enter');
      press(field(), 'ArrowLeft');
      await answered(api, 3);
      await until(() => rowTexts().length === 0 && settled(), 'the result for "22" lands');
      await step(50);
      expect(address()).toBe('/17/customers?q=22');
    });

    it('says once that nothing matches a pending Enter’s empty result, after the keys pause', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      announce.mockClear();
      field().focus();
      typeKey('z');
      press(field(), 'Enter');
      await answered(api, 2);
      await until(() => settled() && rowTexts().length === 0, 'the empty result lands');
      // The no-matches state is silent itself: the one live region says it, once, after the pause.
      const noMatches = (): unknown[][] => announce.mock.calls.filter(([message]) => String(message).startsWith('No matches'));
      expect(host()!.querySelector('tm-search-state [role="status"]')).toBeNull();
      expect(noMatches()).toEqual([]);
      await step(400);
      expect(noMatches()).toEqual([['No matches. Clear the filters or widen the search.', 'polite']]);
      await step(1000);
      expect(noMatches()).toHaveLength(1);
      expect(address()).toBe('/17/customers?q=z');
    });

    it('announces a result only once no key was pressed for half a second', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api } = await open();
      fakeClock();
      api.respond('customers/query', searched(customers(3)));
      announce.mockClear();
      field().focus();
      typeKey('2');
      await until(() => rowTexts().length === 1, 'the result lands');
      await step(300);
      expect(announce).not.toHaveBeenCalled();
      // A key that changes nothing still puts the announcement off.
      press(field(), 'Shift');
      await step(400);
      expect(announce).not.toHaveBeenCalled();
      await step(150);
      expect(announce).toHaveBeenCalledWith('1 result', 'polite');
    });

    it('takes a printable key the grid leaves unhandled, replacing the field’s text', async () => {
      const { page, rig } = await open('/17/customers?q=Customer', { respond: searched(customers(3)) });
      await (await page.getGrid())!.pressKeys(TestKey.DOWN_ARROW);
      const cell = document.activeElement!;
      expect(cell.getAttribute('role')).toBe('gridcell');
      press(cell, '2');
      expect(document.activeElement).toBe(field());
      expect(field().value).toBe('2');
      await tmSettleUntil(() => address() === '/17/customers?q=2', 'the typed key searches');
      await resettle();
      expect(rowTexts()).toHaveLength(1);
      expect(rig.telemetry.recent().some((item) => item.name === 'tm.search.type-to-search')).toBe(true);
    });

    it('takes a paste the grid leaves unhandled, on one line', async () => {
      const { page } = await open('/17/customers', { respond: searched(customers(3)) });
      await (await page.getGrid())!.pressKeys(TestKey.DOWN_ARROW);
      const data = new DataTransfer();
      data.setData('text/plain', 'Customer\n3');
      document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      expect(field().value).toBe('Customer 3');
      await tmSettleUntil(() => address() === '/17/customers?q=Customer%203', 'the paste searches');
    });

    it('leaves a key the loaded page-size select takes to its typeahead', async () => {
      // The page size shows from `md` up, so the page opens wide.
      const wide: Partial<TmBreakpoints> = { current: signal<TmBreakpoint>('xl').asReadonly(), atLeast: () => signal(true).asReadonly() };
      const { api, page } = await open('/17/customers', { respond: searched(customers(60)), providers: [{ provide: TmBreakpoints, useValue: wide }] });
      const select = (await (await page.getPager()).getSizeSelect())!;
      const trigger = host()!.querySelector<HTMLElement>('tm-pager .tm-select__trigger')!;
      trigger.focus();
      const before = reads(api).length;
      // The select marks the key handled, so type-to-search leaves it.
      expect(press(trigger, '1')).toBe(false);
      await tmSettle();
      expect(field().value).toBe('');
      expect(document.activeElement).not.toBe(field());
      expect(reads(api)).toHaveLength(before);
      expect(await select.isOpen()).toBe(true);
      const active: string[] = [];
      for (const option of await select.getOptions()) {
        if (await option.isActive()) {
          active.push(await option.getText());
        }
      }
      expect(active).toEqual(['100 per page']);
    });

    it('undoes an accidental key with no request, back to the page and the highlighted row it left', async () => {
      const { api, page, rig } = await open('/17/customers?page=2', { respond: searched(customers(60)) });
      const grid = (await page.getGrid())!;
      await grid.pressKeys(TestKey.DOWN_ARROW, TestKey.DOWN_ARROW, TestKey.DOWN_ARROW);
      const active = await grid.getActiveRowIndex();
      expect(rowTexts()[0]![0]).toBe('C-051');

      press(document.activeElement!, 'C');
      await tmSettleUntil(() => address() === '/17/customers?q=C', 'the accidental key searches');
      await resettle();
      expect(rowTexts()[0]![0]).toBe('C-001');
      expect(reads(api)).toHaveLength(2);

      // Undo in the field takes the key back: the anchor's rows return from memory.
      expect(document.activeElement).toBe(field());
      document.execCommand('undo');
      await tmSettleUntil(() => address() === '/17/customers?page=2', 'the undo restores the page');
      await resettle();
      expect(field().value).toBe('');
      expect(rowTexts()[0]![0]).toBe('C-051');
      expect(reads(api)).toHaveLength(2);
      expect(await grid.getActiveRowIndex()).toBe(active);
      const timing = rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.search.query')
        .at(-1);
      expect(timing?.props).toEqual(expect.objectContaining({ source: 'anchor', outcome: 'ok' }));
    });

    it('seeds no highlight from a restore that reads again, for an anchor taken while a read ran', async () => {
      const { api, rig } = await open('/17/customers', { respond: searched(customers(60)) });
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(60))));
      void rig.router.navigateByUrl('/17/customers?page=2');
      await step(10);
      expect(settled()).toBe(false);
      // The run's anchor is page 2, whose read has not answered yet.
      field().focus();
      typeKey('C');
      // The page's read, page 2's, then the read for "C" that supersedes it.
      await answered(api, 3);
      await until(() => settled() && address() === '/17/customers?q=C', 'the result for "C" lands');
      // A typed result seeds its first row.
      expect(field().getAttribute('aria-activedescendant')).not.toBeNull();

      const before = reads(api).length;
      document.execCommand('delete');
      await answered(api, before + 1);
      await until(() => settled() && address() === '/17/customers?page=2', 'the restore reads page 2 again');
      expect(reads(api)).toHaveLength(before + 1);
      expect(rowTexts()[0]![0]).toBe('C-051');
      // The restore puts back the anchor's highlight, none, and seeds no first row.
      expect(document.activeElement).toBe(field());
      expect(field().getAttribute('aria-activedescendant')).toBeNull();
    });

    it('clears on its clear button as an undoable edit, keeping focus in the field', async () => {
      const { api, page } = await open('/17/customers?q=Customer', { respond: searched(customers(3)) });
      await page.clearSearchField();
      await tmSettleUntil(() => address() === '/17/customers', 'the clear searches everything');
      expect(document.activeElement).toBe(field());
      expect(await page.getSearchText()).toBe('');
      expect(await page.isClearSearchShown()).toBe(false);
      document.execCommand('undo');
      await tmSettleUntil(() => address() === '/17/customers?q=Customer', 'the undo restores the text');
      expect(reads(api)).toHaveLength(2);
    });

    it('shows the text of a query from elsewhere: Clear search, a link and Back', async () => {
      const { page, rig, location } = await open('/17/customers?q=zzz', { respond: searched(customers(3)) });
      await page.clickStateAction('Clear search');
      await resettle();
      expect(await page.getSearchText()).toBe('');
      await rig.router.navigateByUrl('/17/customers?q=Customer%202');
      await resettle();
      expect(await page.getSearchText()).toBe('Customer 2');
      // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
      TestBed.inject(Router).setUpLocationChangeListener();
      location.back();
      await tmSettleUntil(() => rowTexts().length === 3, 'Back returns to the query before');
      await resettle();
      expect(address()).toBe('/17/customers');
      expect(await page.getSearchText()).toBe('');
    });
  });

  describe('the undo anchor', () => {
    /**
     * Takes "C" back with Backspace and types it again, and expects the
     * Backspace to have started a new run: its anchor is "C", so the second
     * "C" restores from memory with no request. A restore of the old run's
     * anchor would have ended that run, and the second "C" would read.
     *
     * @param api - The fake API.
     */
    async function expectNewRun(api: TmFakeApi): Promise<void> {
      const before = reads(api).length;
      await backspace();
      expect(reads(api)).toHaveLength(before + 1);
      await typeC();
      expect(reads(api)).toHaveLength(before + 1);
    }

    /** Types "C" into the empty field, a run's first change, and waits for its result. */
    async function typeC(): Promise<void> {
      field().focus();
      typeKey('C');
      await tmSettleUntil(() => address().includes('q=C'), 'the result for "C" lands');
      await resettle();
    }

    /** Takes the field's text back with Backspace, and waits for what it shows. */
    async function backspace(): Promise<void> {
      field().focus();
      document.execCommand('delete');
      await tmSettleUntil(() => !address().includes('q=C'), 'the text goes back');
      await resettle();
    }

    /**
     * The source the last read reported, or `anchor` for a restore from memory.
     *
     * @param rig - The rig.
     * @returns The source.
     */
    function lastSource(rig: TmEntityRig): unknown {
      return rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.search.query')
        .at(-1)?.props?.['source'];
    }

    it('ends its run on a change that is not the text, so the text that comes back reads', async () => {
      const { api, page, rig } = await open('/17/customers', { respond: searched(customers(60)) });
      await typeC();
      await (await page.getPager()).next();
      await tmSettleUntil(() => address() === '/17/customers?q=C&page=2', 'the next page loads');
      await resettle();
      const before = reads(api).length;
      await backspace();
      expect(address()).toBe('/17/customers');
      expect(reads(api)).toHaveLength(before + 1);
      expect(lastSource(rig)).toBe('typing');
    });

    it('drops on Refresh, so the text that comes back starts a new run', async () => {
      const { api, page } = await open('/17/customers', { respond: searched(customers(3)) });
      await typeC();
      await page.refresh();
      await resettle();
      await expectNewRun(api);
    });

    it('drops on a move of the entity’s descriptor, so the text that comes back starts a new run', async () => {
      const { api, rig } = await open('/17/customers', { respond: searched(customers(3)) });
      await typeC();
      // The tenant gains a second language: a new descriptor, the user's language as it was.
      await rig.move({ ...rig.docs, settings: tmEntityDocs({ languages: 2 }).settings });
      await resettle();
      await expectNewRun(api);
    });

    it('stays through a language switch that needs no re-read, and restores from memory', async () => {
      const { api, rig } = await open('/17/customers?order=Currency', { languages: 2, respond: searched(customers(3)) });
      await typeC();
      await tmSwitchLanguage('ar');
      await resettle();
      const before = reads(api).length;
      await backspace();
      expect(address()).toBe('/17/customers?order=Currency');
      expect(reads(api)).toHaveLength(before);
      expect(lastSource(rig)).toBe('anchor');
      expect(rowTexts()).toHaveLength(3);
    });

    it('restores with a read when its rows answer the language left alone', async () => {
      const localized = (call: TmFakeApiCall): TmJsonObject => ({ ...searched(customers(3))(call), localized: true });
      const { api } = await open('/17/customers?order=Currency', { languages: 2, respond: localized });
      await typeC();
      TestBed.inject(TmLocalization).setLanguage('ar');
      await tmSettleUntil(() => reads(api).length === 3 && settled(), 'the switch reads again');
      await backspace();
      expect(address()).toBe('/17/customers?order=Currency');
      expect(reads(api)).toHaveLength(4);
      expect(reads(api).at(-1)!['search'] ?? null).toBeNull();
    });

    it('restores with a read when the switch rebuilt a request its rows cannot answer', async () => {
      const { api } = await open('/17/customers?order=Name', { languages: 2, respond: searched(customers(3)) });
      await typeC();
      TestBed.inject(TmLocalization).setLanguage('ar');
      // The switch re-reads the text's rows under the Arabic name's order.
      await tmSettleUntil(() => reads(api).length === 3 && settled(), 'the switch reads again');
      const before = reads(api).length;
      await backspace();
      expect(address()).toBe('/17/customers?order=Name');
      expect(reads(api)).toHaveLength(before + 1);
      const restored = reads(api).at(-1)!;
      expect(restored['search'] ?? null).toBeNull();
      expect(restored['orderBy']).toBe(reads(api)[2]!['orderBy']);
      expect(restored['orderBy']).not.toBe(reads(api)[0]!['orderBy']);
    });

    it('opens the first row on an Enter pressed while a restore reads, not the restored highlight', async () => {
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const { api, page } = await open('/17/customers?order=Name', { languages: 2, respond: searched(customers(3)) });
      // The anchor holds the third row's highlight; the result for "C" seeds the first row.
      const grid = (await page.getGrid())!;
      await grid.pressKeys(TestKey.DOWN_ARROW, TestKey.DOWN_ARROW, TestKey.DOWN_ARROW);
      await typeC();
      TestBed.inject(TmLocalization).setLanguage('ar');
      await tmSettleUntil(() => reads(api).length === 3 && settled(), 'the switch reads again');
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      // Backspace restores with a read, since the switch rebuilt the request; Enter comes before it lands.
      field().focus();
      document.execCommand('delete');
      press(field(), 'Enter');
      // The page's read, "C", the switch's re-read, then the restore's.
      await answered(api, 4);
      await until(() => address().startsWith('/17/customers/'), 'the pending Enter opens a row');
      expect(address()).toBe('/17/customers/1');
    });

    it('restores on Clear search, a text change like the field’s own, from memory', async () => {
      const { api, page, rig } = await open('/17/customers', { respond: searched(customers(3)) });
      field().focus();
      typeKey('z');
      await tmSettleUntil(() => address() === '/17/customers?q=z', 'the result for "z" lands');
      await resettle();
      const before = reads(api).length;
      await page.clickStateAction('Clear search');
      await tmSettleUntil(() => address() === '/17/customers', 'Clear search restores the page');
      await resettle();
      expect(reads(api)).toHaveLength(before);
      expect(lastSource(rig)).toBe('anchor');
      expect(field().value).toBe('');
      expect(rowTexts()).toHaveLength(3);
    });
  });

  describe('the pending Enter', () => {
    afterEach(() => vi.useRealTimers());

    it('disarms when focus leaves the field', async () => {
      const { api } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('2');
      press(field(), 'Enter');
      field().blur();
      await answered(api, 2);
      await until(() => rowTexts().length === 1 && settled(), 'the result for "2" lands');
      await step(50);
      expect(address()).toBe('/17/customers?q=2');
    });

    it('disarms on Back, a navigation through history', async () => {
      const { api, rig, location } = await open('/17/customers?q=Customer%202', { respond: searched(customers(3)) });
      await rig.router.navigateByUrl('/17/customers');
      await resettle();
      TestBed.inject(Router).setUpLocationChangeListener();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('3');
      press(field(), 'Enter');
      location.back();
      // The page's read, the unfiltered page's, "3", then the query Back returns to.
      await answered(api, 4);
      await until(() => address() === '/17/customers?q=Customer%202' && rowTexts().length === 1 && settled(), 'Back lands on the query before');
      await step(200);
      expect(address()).toBe('/17/customers?q=Customer%202');
    });

    it('disarms on Back, though the page’s own address write supersedes it', async () => {
      const { api, rig, location } = await open('/17/customers?q=Customer%202', { respond: searched(customers(3)) });
      await rig.router.navigateByUrl('/17/customers');
      await resettle();
      const router = TestBed.inject(Router);
      router.setUpLocationChangeListener();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('2');
      await step(10);
      press(field(), 'Enter');
      // The Back starts, and a write of the page's own address supersedes it, so the navigation
      // that ends leaves the canonical as it was.
      const supersede = router.events.subscribe((event) => {
        if (event instanceof NavigationStart && event.navigationTrigger === 'popstate') {
          void router.navigateByUrl('/17/customers?q=2');
        }
      });
      onTestFinished(() => supersede.unsubscribe());
      location.back();
      await answered(api, 3);
      await until(() => rowTexts().length === 1 && settled(), 'the result for "2" lands');
      await step(300);
      expect(address()).not.toBe('/17/customers/2');
      expect(rig.telemetry.recent().some((item) => item.name === 'tm.search.open')).toBe(false);
    });

    it('stays armed through a navigation to the page’s own address', async () => {
      const { api, rig } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('2');
      press(field(), 'Enter');
      void rig.router.navigateByUrl('/17/customers?q=2');
      await answered(api, 2);
      await until(() => address() === '/17/customers/2', 'the pending Enter opens the first row of the result for "2"');
    });

    it('disarms on a navigation to another page, though the page stays', async () => {
      const { api, rig } = await open();
      fakeClock();
      api.respond('customers/query', later(100, searched(customers(3))));
      field().focus();
      typeKey('2');
      press(field(), 'Enter');
      // A navigation away starts, and a newer one back to this page supersedes it.
      void rig.router.navigateByUrl('/17/currencies');
      void rig.router.navigateByUrl('/17/customers?q=2');
      await answered(api, 2);
      await until(() => rowTexts().length === 1 && settled(), 'the result for "2" lands');
      await step(50);
      expect(address()).toBe('/17/customers?q=2');
    });
  });

  describe('the keys on the page', () => {
    /**
     * Presses a key where focus rests, as the browser dispatches it there.
     *
     * @param target - The element with focus: the title, `main` or the body.
     * @param key - The key.
     * @param init - The modifiers.
     * @returns Whether the page took the key (prevented its default).
     */
    function pageKey(target: Element, key: string, init: KeyboardEventInit = {}): boolean {
      return !target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    }

    it('drive the results from the title, main and the page itself, as from the field', async () => {
      const opened = vi.spyOn(window, 'open').mockReturnValue(null);
      onTestFinished(() => opened.mockRestore());
      const { page } = await open();
      const grid = (await page.getGrid())!;
      const title = host()!.querySelector<HTMLElement>('[tmPageTitle]')!;
      // The shell's region, which a navigation may leave focus on.
      const main = document.body.appendChild(document.createElement('main'));
      onTestFinished(() => main.remove());

      expect(pageKey(title, 'ArrowDown')).toBe(true);
      expect(pageKey(main, 'ArrowDown')).toBe(true);
      expect(pageKey(document.body, 'ArrowDown')).toBe(true);
      expect(pageKey(document.body, 'ArrowUp')).toBe(true);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBe(1);
      // A page down reaches the last of the three rows, a page up the first.
      expect(pageKey(document.body, 'PageDown')).toBe(true);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBe(2);
      expect(pageKey(document.body, 'PageUp')).toBe(true);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBe(0);

      // Another modifier, or focus on a control, leaves the key alone.
      expect(pageKey(document.body, 'ArrowDown', { shiftKey: true })).toBe(false);
      expect(pageKey(document.body, 'ArrowDown', { altKey: true })).toBe(false);
      expect(pageKey(host()!.querySelector('[data-tm-refresh]')!, 'ArrowDown')).toBe(false);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBe(0);

      // Mod+Enter opens the highlighted row in a new tab; Enter opens it here.
      expect(pageKey(document.body, 'Enter', MOD)).toBe(true);
      expect(opened).toHaveBeenCalledWith('/17/customers/1', '_blank', 'noopener');
      pageKey(document.body, 'ArrowDown');
      expect(pageKey(title, 'Enter')).toBe(true);
      await tmSettleUntil(() => address() === '/17/customers/2', 'Enter opens the highlighted row');
    });

    it('leave the keys alone while a dialog is open over the page, its focus dropped to the body', async () => {
      const { page } = await open();
      const grid = (await page.getGrid())!;
      const ref = TestBed.inject(TmModal).open(TmTestDialog, { title: 'Dialog' });
      await tmSettleUntil(() => document.querySelector('.tm-test-dialog__close') !== null, 'the dialog opens');
      // A render removed the dialog's focused element: focus falls to the body under the dialog.
      (document.activeElement as HTMLElement | null)?.blur();
      expect(pageKey(document.body, 'ArrowDown')).toBe(false);
      expect(pageKey(document.body, 'Enter')).toBe(false);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBeNull();
      expect(address()).toBe('/17/customers');

      ref.close();
      await tmSettleUntil(() => document.querySelector('.tm-test-dialog__close') === null, 'the dialog closes');
      (document.activeElement as HTMLElement | null)?.blur();
      expect(pageKey(document.body, 'ArrowDown')).toBe(true);
      await tmSettle();
      expect(await grid.getActiveRowIndex()).toBe(0);
    });

    it('tint the active row only while the keys can move it: from the field or the page itself, not a control', async () => {
      const { page } = await open('/17/customers', { customer: DECLARED });
      const keyed = (selector: string, name: string): boolean => host()!.querySelector(selector)!.classList.contains(name);
      field().focus();
      await tmSettle();
      expect(keyed('tm-grid', 'tm-grid--keyed')).toBe(true);
      // A control's keys are its own.
      host()!.querySelector<HTMLElement>('[data-tm-refresh]')!.focus();
      await tmSettle();
      expect(keyed('tm-grid', 'tm-grid--keyed')).toBe(false);
      // Focus back on the page itself, then on the title.
      (document.activeElement as HTMLElement).blur();
      await tmSettle();
      expect(keyed('tm-grid', 'tm-grid--keyed')).toBe(true);
      host()!.querySelector<HTMLElement>('[data-tm-refresh]')!.focus();
      host()!.querySelector<HTMLElement>('[tmPageTitle]')!.focus();
      await tmSettle();
      expect(keyed('tm-grid', 'tm-grid--keyed')).toBe(true);

      // The tiles alike.
      await page.setView('Tiles');
      await tmSettleUntil(() => host()?.querySelector('tm-tiles .tm-tiles__item[data-index]') != null, 'the tiles show');
      host()!.querySelector<HTMLElement>('[data-tm-refresh]')!.focus();
      await tmSettle();
      expect(keyed('tm-tiles', 'tm-tiles--keyed')).toBe(false);
      field().focus();
      await tmSettle();
      expect(keyed('tm-tiles', 'tm-tiles--keyed')).toBe(true);
    });
  });

  describe('the row menu', () => {
    it('opens the highlighted row in a new tab and copies its link', async () => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const opened = vi.spyOn(window, 'open').mockReturnValue(null);
      onTestFinished(() => opened.mockRestore());
      const written = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      onTestFinished(() => written.mockRestore());
      const { page } = await open();
      const grid = (await page.getGrid())!;
      await grid.pressKeys(TestKey.DOWN_ARROW);
      const row = (await grid.getActiveRowIndex())! + 1;

      let menu = await grid.openContextMenu();
      expect(await menu.getItemLabels()).toEqual(expect.arrayContaining(['Open in new tab', 'Copy link']));
      await menu.clickItem('Open in new tab');
      expect(opened).toHaveBeenCalledWith(`/17/customers/${row}`, '_blank', 'noopener');

      menu = await grid.openContextMenu();
      await menu.clickItem('Copy link');
      await tmSettle();
      expect(written).toHaveBeenCalledWith(new URL(`/17/customers/${row}`, document.baseURI).href);
      expect(announce).toHaveBeenCalledWith('Link copied', 'polite');
    });

    it('acts on the row it was opened on, though a selection keeps the active row elsewhere', async () => {
      const opened = vi.spyOn(window, 'open').mockReturnValue(null);
      onTestFinished(() => opened.mockRestore());
      const written = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      onTestFinished(() => written.mockRestore());
      const { page, rig } = await open();
      const grid = (await page.getGrid())!;
      // The first row is active, and the selection reaches the third (a plain click would open the row).
      await grid.pressKeys(TestKey.DOWN_ARROW);
      await grid.shiftClickCell(2, 1);
      expect(await grid.getActiveRowIndex()).toBe(0);

      let menu = await contextMenuOn(rig, cellOf(2));
      await menu.clickItem('Open in new tab');
      expect(opened).toHaveBeenCalledWith('/17/customers/3', '_blank', 'noopener');
      expect(await grid.getActiveRowIndex()).toBe(0);

      menu = await contextMenuOn(rig, cellOf(1));
      await menu.clickItem('Copy link');
      await tmSettle();
      expect(written).toHaveBeenCalledWith(new URL('/17/customers/2', document.baseURI).href);
    });

    it('offers no row items on a column header’s menu, nor with no rows', async () => {
      const { page, rig } = await open('/17/customers?q=zzz', { respond: searched(customers(3)) });
      let menu = await contextMenuOn(rig, header('Code'));
      expect(await menu.getItemLabels()).not.toContain('Open in new tab');
      expect(await menu.getItemLabels()).not.toContain('Copy link');
      await closeMenu();

      await page.clickStateAction('Clear search');
      await resettle();
      menu = await contextMenuOn(rig, header('Name'));
      expect(await menu.getItemLabels()).not.toContain('Open in new tab');
      await closeMenu();
      // A data cell's menu still offers them.
      menu = await contextMenuOn(rig, cellOf(0));
      expect(await menu.getItemLabels()).toEqual(expect.arrayContaining(['Open in new tab', 'Copy link']));
    });

    it('offers no row items on a column header’s menu opened from the keyboard', async () => {
      const { rig } = await open('/17/customers', { respond: searched(customers(3)) });
      const code = header('Code');
      code.focus();
      // The Menu key or Shift+F10 on a focused header reaches the browser, whose menu event has no point.
      code.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
      await tmSettleUntil(() => document.querySelector('.tm-menu__panel') !== null, 'the context menu opens');
      const menu = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmMenuHarness);
      const labels = await menu.getItemLabels();
      expect(labels).toContain('Copy');
      expect(labels).not.toContain('Open in new tab');
      expect(labels).not.toContain('Copy link');
    });
  });

  describe('Create', () => {
    it('links to the create page while the user may create', async () => {
      const { page } = await open();
      expect(await page.getCreate()).toEqual({ href: '/17/customers/new', label: 'New customer', disabledReason: null });
    });

    it('says why it is disabled while the user may not', async () => {
      const { page } = await open('/17/customers', { access: { isSystem: false, securables: [{ resource: 'acme.Customer', action: 'Read', hasFilter: false, hasDirectGrant: true }] } });
      const create = await page.getCreate();
      expect(create?.href).toBeNull();
      expect(create?.disabledReason).toBeTruthy();
    });
  });

  describe('the More menu', () => {
    it('loads with a menu page action, opens from More and runs it', async () => {
      const run = vi.fn(() => Promise.resolve());
      const { rig, page } = await open('/17/customers', {
        customer: { ...CUSTOMER, pageActions: [{ id: 'acme.customer.export', labelKey: 'Acme_Export', group: 'menu', run }] },
        labels: { en: { Acme_Export: 'Export' } },
      });
      // The menu's code loads once there is a menu action; More shows when it has.
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more]') != null, 'the More menu loads');
      expect(await page.hasMore()).toBe(true);

      host()!.querySelector<HTMLElement>('[data-tm-more]')!.click();
      await tmSettle();
      const menu = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmMenuHarness);
      expect(await menu.getItemLabels()).toEqual(['Export']);
      await menu.clickItem('Export');
      await tmSettleUntil(() => run.mock.calls.length > 0, 'the action runs');
      expect(run).toHaveBeenCalledTimes(1);
    });

    it('never renders the menu for a page without a menu action', async () => {
      const { page } = await open();
      expect(await page.hasMore()).toBe(false);
      // The deferred block's content holds the menu itself, so no menu means the block stayed unloaded.
      expect(host()!.querySelector('.tm-search-host__more tm-menu')).toBeNull();
    });
  });

  describe('the view', () => {
    it('shows the declared tiles below md, and the grid from the toggle with no request', async () => {
      const { api, page, rig } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await tmSettleUntil(() => host()?.querySelector('tm-tiles') != null, 'the tiles load');
      expect(await page.getView()).toBe('Tiles');
      expect(await page.getGrid()).toBeNull();
      expect(await (await page.getTiles())!.getTileTitles()).toEqual(['Customer 1', 'Customer 2', 'Customer 3']);
      const before = reads(api).length;
      await page.setView('Grid');
      await resettle();
      expect(await page.getGrid()).not.toBeNull();
      expect(await page.getTiles()).toBeNull();
      expect(address()).toBe('/17/customers?view=grid');
      expect(reads(api)).toHaveLength(before);
      expect(events(rig, 'tm.search.view-changed')).toEqual([{ view: 'grid', list: false }]);
    });

    it('follows the width across md, back to the narrow view a toggle chose', async () => {
      const { page, width } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await page.setView('Grid');
      await resettle();
      // A desktop peek shows the wide class's view and leaves the narrow half alone.
      width.set('xl');
      await resettle();
      expect(await page.getView()).toBe('Grid');
      width.set('xs');
      await resettle();
      expect(await page.getView()).toBe('Grid');
      expect(await page.getGrid()).not.toBeNull();
    });
  });

  describe('the toolbar below sm', () => {
    it('folds Refresh and the view toggle into More, so the pager ends the row alone', async () => {
      const { api, page } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more]') != null, 'More loads');
      expect(await page.hasRefreshButton()).toBe(false);
      expect(host()!.querySelector('tm-segmented[data-tm-view], .tm-search-host__separator')).toBeNull();
      const end = host()!.querySelector('.tm-page-header__toolbar > .tm-page-header__end')!;
      expect([...end.children].map((child) => child.localName)).toEqual(['tm-pager']);

      // The folded items follow the menu's own: Refresh, then the views with the one shown checked.
      const menu = await page.openMore();
      expect((await menu.getItemLabels()).slice(-3)).toEqual(['Refresh', 'Grid', 'Tiles']);
      expect(await menu.isChecked('Tiles')).toBe(true);
      expect(await menu.isChecked('Grid')).toBe(false);
      const before = reads(api).length;
      await menu.clickItem('Refresh');
      await tmSettleUntil(() => reads(api).length > before, 'Refresh reads again');

      // A view picked from More shows as the toggle's would, with no request.
      await resettle();
      const after = reads(api).length;
      await page.setView('Grid');
      await resettle();
      expect(await page.getView()).toBe('Grid');
      expect(await page.getGrid()).not.toBeNull();
      expect(reads(api)).toHaveLength(after);
    });

    it("refreshes through More's folded item from the page's harness", async () => {
      const { api, page } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more][data-tm-folded]') != null, 'More loads folded');
      const before = reads(api).length;
      await page.refresh();
      await tmSettleUntil(() => reads(api).length > before, 'Refresh reads again');
    });

    it("refuses to refresh while nothing is folded: before the first answer, More holds only the page's own actions", async () => {
      // The first read is held until the test lets it answer.
      let release!: () => void;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      const width = signal<TmBreakpoint>('xs');
      const rig = await tmEntityRig({ access: { isSystem: true }, customer: DECLARED, providers: [{ provide: TmBreakpoints, useValue: breakpoints(width) }] });
      const respond = answer(customers(3));
      rig.api.respond('customers/query', async (call: TmFakeApiCall) => {
        await held;
        return respond(call);
      });
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more]') != null, "More loads with the page's own actions");
      // The held read keeps the page from settling, so the harness reads it as it stands.
      await manualChangeDetection(async () => {
        const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
        expect(await page.hasRefreshButton()).toBe(false);
        const before = rig.api.calls().length;

        await expect(page.refresh()).rejects.toThrow('The search page shows no Refresh.');
        // No item of the page's own ran in its place.
        expect(rig.api.calls()).toHaveLength(before);
      });
      release();
      await tmSettleUntil(settled, 'the first answer lands');
    });

    it('shows them on the row again from sm up', async () => {
      const { page, width } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more]') != null, 'More loads');
      width.set('sm');
      await resettle();
      expect(await page.hasRefreshButton()).toBe(true);
      expect(host()!.querySelector('tm-segmented[data-tm-view]')).not.toBeNull();
      // More held nothing else, so it hides.
      expect(await page.hasMore()).toBe(false);
    });
  });

  describe('the tiles', () => {
    /** Waits until the tiles' chunk has loaded and the tiles show. */
    async function tilesShow(): Promise<void> {
      await tmSettleUntil(() => host()?.querySelector('tm-tiles .tm-tiles__item[data-index]') != null, 'the tiles show');
    }

    /**
     * The rendered tile at an index among the rows.
     *
     * @param index - The index.
     * @returns Its element.
     */
    function tileAt(index: number): HTMLElement {
      return host()!.querySelector<HTMLElement>(`.tm-tiles__item[data-index="${index}"]`)!;
    }

    /**
     * The tone of a tile's badge.
     *
     * @param index - The tile's index.
     * @returns The tone, or `null` when it shows no badge.
     */
    function badgeTone(index: number): string | null {
      return tileAt(index).querySelector('tm-badge')?.getAttribute('data-tone') ?? null;
    }

    /**
     * The source each tile's image is handed, by the tile's index.
     *
     * @param rig - The rig, whose fixture renders the page.
     * @returns The sources; `null` for a tile with no image.
     */
    function imageSources(rig: TmEntityRig): (string | null)[] {
      return [0, 1, 2].map((index) => {
        const image = rig.router.fixture.debugElement.query(By.css(`.tm-tiles__item[data-index="${index}"] tm-image`));
        return image === null ? null : (image.componentInstance as { src(): string | null }).src();
      });
    }

    it("map the declared parts: the thumbnail, the title linking to the row's target, the subtitle and the Active badge", async () => {
      const { page, rig } = await open('/17/customers', { width: 'xs', customer: DECLARED, rows: pictured() });
      await tilesShow();
      const tiles = (await page.getTiles())!;
      const [first, second] = await tiles.getTiles();
      expect(await first!.getTitle()).toBe('Customer 1');
      expect(await first!.getHref()).toMatch(/\/17\/customers\/1$/);
      expect(await first!.getCornerText('bottomStart')).toBe('C-001');
      expect(await first!.getCornerText('bottomEnd')).toBe('Active');
      expect(await second!.getCornerText('bottomEnd')).toBe('Inactive');
      expect([badgeTone(0), badgeTone(1)]).toEqual(['success', 'neutral']);
      // The thumbnail only where the policy has one and the row lists it; no image for a row with none.
      const urls = TestBed.inject(TmUrls);
      const sources = imageSources(rig);
      expect(sources[0]).toBe(urls.blob('customer-image', 500, { variant: 'thumb' }));
      expect(sources[1]).toBe(urls.blob('customer-image', 501));
      expect(sources[2] ?? null).toBeNull();
    });

    it("show a number at the top end as numeric text, an enum's label as a neutral badge and another bool's label while true", async () => {
      const declared = { ...DECLARED, tile: { title: 'Name', topEnd: 'CreditLimit', badge: 'CustomerType' } };
      const { page } = await open('/17/customers', { width: 'xs', customer: declared as typeof DECLARED, rows: pictured() });
      await tilesShow();
      const [first, second] = await (await page.getTiles())!.getTiles();
      expect(tileAt(0).querySelector('.tm-tiles__corner--top-end')!.classList).toContain('tm-tiles__corner--numeric');
      expect((await first!.getCornerText('topEnd'))!.replace(/\D/g, '')).toMatch(/^1000/);
      expect(await second!.getCornerText('bottomEnd')).toBe('Retail');
      expect(badgeTone(1)).toBe('neutral');
    });

    it("show another bool's label as its badge while it is true, and no badge while it is false", async () => {
      const declared = { ...DECLARED, tile: { title: 'Name', badge: 'CreatedBy.IsActive' } };
      const { page } = await open('/17/customers', { width: 'xs', customer: declared as typeof DECLARED, rows: pictured() });
      await tilesShow();
      const [first, second] = await (await page.getTiles())!.getTiles();
      expect(await first!.getCornerText('bottomEnd')).not.toBe('Active');
      expect(await first!.getCornerText('bottomEnd')).toMatch(/\S/);
      expect(badgeTone(0)).toBe('neutral');
      expect(await second!.hasCornerBadge('bottomEnd')).toBe(false);
    });

    it('take the default parts with no tile declared: the image, the display name in its parts and the Active badge', async () => {
      const { page, rig } = await open('/17/customers', { width: 'xs', rows: pictured() });
      await tilesShow();
      const [first] = await (await page.getTiles())!.getTiles();
      expect(await first!.getTitle()).toMatch(/C-001.*Customer 1/);
      expect(await first!.getCornerText('bottomStart')).toBeNull();
      expect(await first!.getCornerText('bottomEnd')).toBe('Active');
      expect(imageSources(rig)[0]).toBe(TestBed.inject(TmUrls).blob('customer-image', 500, { variant: 'thumb' }));
    });

    it("draw a declared component's body, handed the row's id and the row", async () => {
      const declared = { ...DECLARED, tile: { component: () => Promise.resolve(TmTestTile) } };
      const { page } = await open('/17/customers', { width: 'xs', customer: declared as typeof DECLARED });
      await tmSettleUntil(() => host()?.querySelector('[data-tm-test-tile]') != null, 'the tile component loads');
      expect([...host()!.querySelectorAll('[data-tm-test-tile]')].map((body) => body.textContent)).toEqual(['1:C-001', '2:C-002', '3:C-003']);
      expect(await (await page.getTiles())!.getTiles()).toHaveLength(3);
    });

    it('take back the offset an undo anchor remembered once its rows land', async () => {
      await open('/17/customers', { width: 'xs', customer: DECLARED, respond: searched(customers(60)) });
      await tilesShow();
      // The page takes a fixed height, so the tiles scroll their rows.
      host()!.style.blockSize = '400px';
      await tmSettle();
      const scroller = (): HTMLElement => host()!.querySelector<HTMLElement>('.tm-tiles__scroller')!;
      scroller().scrollTop = 300;
      scroller().dispatchEvent(new Event('scroll'));
      await tmSettle();
      const offset = scroller().scrollTop;
      expect(offset).toBeGreaterThan(0);

      field().focus();
      typeKey('C');
      await tmSettleUntil(() => address() === '/17/customers?q=C', 'the result for "C" lands');
      await resettle();
      scroller().scrollTop = 0;
      scroller().dispatchEvent(new Event('scroll'));
      await tmSettle();

      document.execCommand('undo');
      await tmSettleUntil(() => address() === '/17/customers', 'the undo restores the query');
      await resettle();
      await tmSettleUntil(() => scroller().scrollTop === offset, 'the tiles take back their offset');
    });
  });

  describe('the page state', () => {
    /**
     * Leaves the page for a customer's details page, which remembers the
     * page's state as it goes, once the code it remembers itself with loads.
     *
     * @param rig - The rig.
     */
    async function leave(rig: TmEntityRig): Promise<void> {
      await tmSearchTestReturnLoads();
      await rig.router.navigateByUrl('/17/customers/1');
      await tmSettleUntil(() => host() === null, 'the search page leaves');
    }

    it('returns the list it left with no request', async () => {
      const { api, rig } = await open();
      await leave(rig);
      await rig.router.navigateByUrl('/17/customers');
      await resettle('the page returns');
      expect(reads(api)).toHaveLength(1);
      expect(rowTexts()).toHaveLength(3);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: false, rows: 3 });
    });

    it("shows a volatile entity's remembered rows on return and reads them again under them", async () => {
      const { api, rig } = await open('/17/customers', { customer: { ...CUSTOMER, volatile: true } });
      await leave(rig);
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => settled() && reads(api).length === 2, 'the page reads its rows again');
      expect(rowTexts()).toHaveLength(3);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: true, rows: 3 });
    });

    it('returns with no request when a column is removed, since the remembered rows still carry the rest', async () => {
      const { api, rig } = await open();
      await leave(rig);
      await rig.router.navigateByUrl('/17/customers?cols=Code,Name');
      await resettle('the page returns with fewer columns');
      expect(reads(api)).toHaveLength(1);
      expect(rowTexts()).toHaveLength(3);
      expect(events(rig, 'tm.search.restored')).toHaveLength(1);
    });

    it('reads once when a column is added that the remembered rows do not carry', async () => {
      const { api, rig } = await open();
      await leave(rig);
      await rig.router.navigateByUrl('/17/customers?cols=Code,Name,Currency,CreditLimit');
      await tmSettleUntil(() => settled() && reads(api).length === 2, 'the page reads the added column');
      expect(String(reads(api)[1]!['select'])).toContain('CreditLimit');
      expect(events(rig, 'tm.search.restored')).toHaveLength(0);
    });

    it('reads once when it returns in another order, whose rows it did not remember', async () => {
      const { api, rig } = await open();
      await leave(rig);
      await rig.router.navigateByUrl('/17/customers?order=Name');
      await tmSettleUntil(() => settled() && reads(api).length === 2, 'the page reads the other order');
      expect(reads(api)[1]).toEqual(expect.objectContaining({ orderBy: 'Name1' }));
      expect(events(rig, 'tm.search.restored')).toHaveLength(0);
    });

    it('remembers a row opened as soon as the first result lands, so Back reads nothing', async () => {
      // The first read is held while the return's code, which the read started loading, lands.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const rig = await tmEntityRig({ access: { isSystem: true }, customer: CUSTOMER, providers: WIDE });
      const respond = answer(customers(3));
      rig.api.respond('customers/query', async (call: TmFakeApiCall) => {
        await held;
        return respond(call);
      });
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => host()?.querySelector('[data-tm-skeleton]') != null, 'the skeleton shows');
      await tmSearchTestReturnLoads();
      release();
      await resettle('the first result lands');
      // The row opens at once, with no idle period between.
      await contexts().invoke('search.open', { id: 2 });
      await tmSettleUntil(() => address() === '/17/customers/2', 'the row opens');
      const location = TestBed.inject(Location) as SpyLocation;
      // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
      TestBed.inject(Router).setUpLocationChangeListener();
      location.back();
      await resettle('Back returns to the list');
      expect(reads(rig.api)).toHaveLength(1);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: false, rows: 3 });
    });

    it("takes back the tiles' offset when Back returns from a row it opened", async () => {
      // Every page takes a fixed height, the returning one too, so the tiles scroll their rows. The rig loads no
      // global stylesheet, so nothing holds the page to the viewport's height, and the page's own block size outranks
      // a rule on its tag: the rule takes precedence as an inline height would.
      const sized = document.head.appendChild(document.createElement('style'));
      try {
        const { location, rig } = await open('/17/customers', { width: 'xs', rows: customers(60) });
        const scroller = (): HTMLElement | null => host()?.querySelector<HTMLElement>('.tm-tiles__scroller') ?? null;
        await tmSettleUntil(() => host()?.querySelector('tm-tiles .tm-tiles__item[data-index]') != null, 'the tiles show');

        // The header takes what it needs at xs and the tiles the rest, so the page's height is the header's plus
        // room for several tiles: a fixed page height can leave the tiles less than one tile, or none at all.
        const room = 400;
        const chrome = host()!.getBoundingClientRect().height - scroller()!.getBoundingClientRect().height;
        sized.textContent = `tm-search-host { block-size: ${Math.ceil(chrome) + room}px !important; }`;
        await tmSettleUntil(() => scroller()!.getBoundingClientRect().height >= room, 'the tiles take their room');
        scroller()!.scrollTop = 300;
        scroller()!.dispatchEvent(new Event('scroll'));
        await tmSettle();
        const offset = scroller()!.scrollTop;
        expect(offset).toBeGreaterThan(0);

        // The row opened is one the tiles render wholly in view at that offset, as a press or Enter opens one: the
        // return highlights it, and a highlighted row out of view scrolls into it.
        const view = scroller()!.getBoundingClientRect();
        const shown = [...scroller()!.querySelectorAll<HTMLElement>('.tm-tiles__item[data-index]')].find((tile) => {
          const box = tile.getBoundingClientRect();
          return box.top >= view.top && box.bottom <= view.bottom;
        });
        expect(shown).toBeDefined();
        const id = Number(shown!.getAttribute('data-index')) + 1;

        await tmSearchTestReturnLoads();
        await contexts().invoke('search.open', { id });
        await tmSettleUntil(() => address() === `/17/customers/${id}`, 'the row opens');
        // The page remembered the offset it showed as it left.
        const remembered = TestBed.inject(TmPageState).recall<{ readonly scroll?: number }>(tmPageStateKey('/17/customers'));
        expect(remembered?.scroll).toBe(offset);
        // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
        TestBed.inject(Router).setUpLocationChangeListener();
        location.back();
        await tmSettleUntil(() => settled() && scroller() !== null, 'Back returns to the tiles');
        // It returned with the rows it remembered, read nothing, and its tiles reach that far.
        expect(reads(rig.api)).toHaveLength(1);
        expect(events(rig, 'tm.search.restored').at(-1)).toEqual(expect.objectContaining({ stale: false }));
        expect(scroller()!.scrollHeight - scroller()!.clientHeight).toBeGreaterThanOrEqual(offset);
        await tmSettleUntil(() => scroller()!.scrollTop === offset, 'the tiles take back their offset');
      } finally {
        sized.remove();
      }
    });
  });

  describe('the controls whose code loads apart', () => {
    /** A control as it entered the page. */
    interface TmInserted {
      /** Which control: the tabs, or the view toggle. */
      readonly control: 'tabs' | 'view';
      /** Whether it took a box as it entered. */
      readonly laidOut: boolean;
      /** Whether its stand-in alone gave its wrapper its box as it entered. */
      readonly held: boolean;
    }

    /**
     * Records each control matching a selector as it enters the page while a
     * step runs: the block inserts it before its bindings are applied, and in
     * a browser a frame may paint before the later task that applies them.
     *
     * @param selector - The controls' selector.
     * @param step - The step, which opens the page.
     * @returns Each control as it entered.
     */
    async function insertions(selector: string, step: () => Promise<void>): Promise<TmInserted[]> {
      const box = (element: Element): string => JSON.stringify(element.getBoundingClientRect());
      const inserted: TmInserted[] = [];
      const record = (node: Node): void => {
        const controls = node instanceof HTMLElement ? (node.matches(selector) ? [node] : [...node.querySelectorAll<HTMLElement>(selector)]) : [];
        for (const control of controls.filter((each) => each.isConnected)) {
          const wrapper = control.closest('.tm-search-host__deferred')!;
          const standIn = wrapper.querySelector('.tm-search-view-standin, .tm-search-host__segmented-placeholder, .tm-search-tabs-menu-standin');
          inserted.push({
            control: control.matches('[data-tm-view]') ? 'view' : 'tabs',
            laidOut: control.getClientRects().length > 0,
            held: standIn !== null && box(standIn) === box(wrapper),
          });
        }
      };
      const insertBefore = Node.prototype.insertBefore;
      const appendChild = Node.prototype.appendChild;
      const inserts = vi.spyOn(Node.prototype, 'insertBefore').mockImplementation(function <T extends Node>(
        this: Node,
        node: T,
        child: Node | null,
      ): T {
        const result = insertBefore.call(this, node, child) as T;
        record(node);
        return result;
      });
      const appends = vi.spyOn(Node.prototype, 'appendChild').mockImplementation(function <T extends Node>(
        this: Node,
        node: T,
      ): T {
        const result = appendChild.call(this, node) as T;
        record(node);
        return result;
      });
      try {
        await step();
      } finally {
        inserts.mockRestore();
        appends.mockRestore();
      }
      return inserted;
    }

    it('inserts each segmented control out of layout beside a stand-in that alone gives its wrapper its box', async () => {
      const inserted = await insertions('tm-segmented', async () => {
        await open('/17/customers', { customer: DECLARED });
        await tmSettleUntil(() => host()!.querySelectorAll('tm-segmented[data-labels]').length === 2, 'both controls land');
      });

      // Both controls entered out of layout, with their stand-ins holding the place.
      expect([...new Set(inserted.map((each) => each.control))].sort()).toEqual(['tabs', 'view']);
      expect(inserted.filter((each) => each.laidOut || !each.held)).toEqual([]);
      // Once whole they are laid out, and each wrapper hands down the size step the controls resolve.
      const controls = [...host()!.querySelectorAll('tm-segmented')];
      expect(controls.map((control) => control.getClientRects().length)).toEqual([1, 1]);
      expect(controls.map((control) => control.closest('.tm-search-host__deferred')!.getAttribute('data-size'))).toEqual([
        'sm',
        'sm',
      ]);
    });

    it("inserts the tabs' menu button out of layout beside a stand-in that alone gives its wrapper its box, the same button", async () => {
      const inserted = await insertions('tm-search-tabs-menu', async () => {
        await open('/17/customers', { width: 'md', customer: DECLARED });
        await tmSettleUntil(() => host()!.querySelector('tm-search-tabs-menu[data-tabs]') !== null, 'the menu lands');
      });

      // The menu entered out of layout, with its stand-in holding the place.
      expect(inserted.map((each) => each.control)).toEqual(['tabs']);
      expect(inserted.filter((each) => each.laidOut || !each.held)).toEqual([]);
      // Once whole it is laid out. Its stand-in is out of reach and holds every label; its geometry is the
      // global stylesheet's, which this runner does not load, so the page's warm launch measures it.
      const menu = host()!.querySelector('tm-search-tabs-menu')!;
      const standIn = host()!.querySelector<HTMLElement>('.tm-search-tabs-menu-standin')!;
      expect(menu.getClientRects().length).toBe(1);
      expect(standIn.inert).toBe(true);
      expect([...standIn.querySelectorAll('button > span > span')].map((label) => label.textContent!.trim())).toEqual(['All', 'Open', 'Starred']);
    });

    it("shows the chunk's error view in the rows' place once a control's chunk does not load, asking the worker once however many fail", async () => {
      let checks = 0;
      const rig = await tmEntityRig({
        access: { isSystem: true },
        customer: DECLARED,
        deferBlocks: DeferBlockBehavior.Manual,
        // The worker has an update, so the view is client-outdated.
        providers: [...WIDE, { provide: ɵTM_API_UPDATES, useValue: { check: () => (checks++, Promise.resolve('ready')) } }],
      });
      rig.api.respond('customers/query', answer(customers(3)));
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => rowTexts().length === 3, 'the rows show');
      const before = reported(rig);

      // --- The tabs' segmented control, the page's first deferred block, does not load ---
      const blocks = await rig.router.fixture.getDeferBlocks();
      await blocks[0]!.render(DeferBlockState.Error);
      await tmSettleUntil(() => host()!.querySelector('.tm-search-host__region tm-route-error') !== null, 'the error view shows');
      const region = host()!.querySelector('.tm-search-host__region')!;
      expect(region.textContent).toContain('was updated');
      expect(rowTexts()).toEqual([]);
      // Its stand-in keeps the tabs' place in the header, and the control never came.
      expect(host()!.querySelector('[data-tm-tabs]')).toBeNull();
      expect(host()!.querySelector('.tm-search-host__segmented-placeholder')).not.toBeNull();

      // --- Every other block with an error view of its own fails too: each is reported, and the worker is asked once ---
      // A block Angular holds no @error block for cannot be put in that state, so it is passed over.
      for (const block of blocks.slice(1)) {
        await block.render(DeferBlockState.Error).catch(() => undefined);
      }
      await tmSettle();
      expect(checks).toBe(1);
      expect(reported(rig) - before).toBeGreaterThanOrEqual(2);
      expect(host()!.querySelectorAll('.tm-search-host__region tm-route-error')).toHaveLength(1);
    });

    it("loads the document again from the view's Try again once a module failed after a failure that was no module's", async () => {
      const browser = new TmFakeSessionHost();
      failFiltersLoads(new Error('The panels could not be made.'));
      const rig = await tmEntityRig({
        access: { isSystem: true },
        customer: DECLARED,
        deferBlocks: DeferBlockBehavior.Manual,
        providers: [...WIDE, tmFakeSessionHostProvider(browser)],
      });
      rig.api.respond('customers/query', answer(customers(3)));
      await rig.router.navigateByUrl('/17/customers');
      await tmSettleUntil(() => rowTexts().length === 3, 'the rows show');

      // --- First Filters' code fails, as no module does; then a control's module does not load ---
      host()!.querySelector<HTMLButtonElement>('[data-tm-filters]')!.click();
      await tmSettleUntil(() => host()!.querySelector('.tm-search-host__region tm-route-error') !== null, 'the error view shows');
      await (await rig.router.fixture.getDeferBlocks())[0]!.render(DeferBlockState.Error);
      await tmSettle();

      // --- Try again acts on the module's failure: the document loads again ---
      host()!.querySelector<HTMLButtonElement>('.tm-search-host__region tm-route-error button')!.click();
      await tmSettle();
      expect(browser.reloads).toBe(1);
    });
  });

  describe('the tabs', () => {
    it('show as a segmented control from lg: a leaf tab filters the read and a named tab names its filter', async () => {
      const { api, page, rig } = await open('/17/customers', { customer: DECLARED });
      expect(await page.getTabsForm()).toBe('segmented');
      expect(await page.getTabLabels()).toEqual(['All', 'Open', 'Starred']);
      expect(await page.getTab()).toBe('All');
      await page.selectTab('Open');
      await resettle();
      expect(address()).toBe('/17/customers?tab=open');
      expect(reads(api).at(-1)!['filters']).toEqual(['CreditLimit > 0']);
      await page.selectTab('Starred');
      await resettle();
      expect(address()).toBe('/17/customers?tab=starred');
      expect(reads(api).at(-1)!['filters']).toBeUndefined();
      expect(reads(api).at(-1)!['namedFilters']).toEqual(['starred']);
      expect(events(rig, 'tm.search.filter-applied')).toEqual([{ kind: 'tab' }, { kind: 'tab' }]);
    });

    it('show as a menu button at sm and md, as wide as the widest label', async () => {
      const { api, page } = await open('/17/customers', { width: 'md', customer: DECLARED });
      expect(await page.getTabsForm()).toBe('menu');
      expect(await page.getTabLabels()).toEqual(['All', 'Open', 'Starred']);
      expect(await page.getTab()).toBe('All');
      await page.selectTab('Starred');
      await resettle();
      expect(await page.getTab()).toBe('Starred');
      expect(reads(api).at(-1)!['namedFilters']).toEqual(['starred']);
    });

    it('sit in the Filters popup below sm, and count there when not the first', async () => {
      const { api, page } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      expect(await page.getTabsForm()).toBeNull();
      const filters = await page.openFilters();
      await (await filters.getTabs())!.check('Open');
      await filters.apply();
      await resettle();
      expect(address()).toBe('/17/customers?tab=open');
      expect(reads(api).at(-1)!['filters']).toEqual(['CreditLimit > 0']);
      expect(await page.getFilterCount()).toBe('1');
    });
  });

  describe('the column filters', () => {
    it("head each filterable column with a button named by the column, which applies the column's filter", async () => {
      const { api, page, rig } = await open('/17/customers');
      expect(await page.getColumnFilterNames()).toEqual(['Filter Code', 'Filter Name', 'Filter Currency']);
      const filter = await page.openColumnFilter('Code');
      await (await filter.getTextInput())!.setValue('C-00');
      await filter.apply();
      await resettle();
      expect(address()).toMatch(/^\/17\/customers\?f\.Code=/);
      expect(reads(api).at(-1)!['filters']).toHaveLength(1);
      expect((await page.getColumnFilterNames())[0]).toBe('Filter Code, active');
      expect(await page.getFiltersName()).toBe('Filters, 1 active');
      expect(events(rig, 'tm.search.filter-applied')).toEqual([{ kind: 'column' }]);
      // Focus is back on the button that opened the panel.
      expect(document.activeElement).toBe(host()!.querySelector('[data-tm-filter][data-key="Code"]'));
    });

    it("drop the active flag's column filter on an activatable entity, whose Active only switch stands for it", async () => {
      const { api, page } = await open('/17/customers?f.IsActive=is:false', { customer: DECLARED });
      expect(address()).toBe('/17/customers');
      expect(reads(api).at(-1)!['filters']).toBeUndefined();
      expect(await page.getColumnFilterNames()).toEqual(['Filter Code', 'Filter Name', 'Filter Currency']);
    });
  });

  describe('the Filters popup', () => {
    it('applies its staged edits as one URL write and one read, on page 1', async () => {
      const { api, page, location, rig } = await open('/17/customers?page=2', { rows: customers(60), customer: DECLARED });
      const before = reads(api).length;
      const changes = location.urlChanges.length;
      const filters = await page.openFilters();
      await (await filters.getActiveOnly())!.toggle();
      await (await filters.getCustomSwitch('mine'))!.toggle();
      await (await filters.getCustomOptions('credit'))!.check('High credit');
      // Staged only: nothing reads until Apply.
      expect(reads(api)).toHaveLength(before);
      await filters.apply();
      await resettle();
      expect(reads(api)).toHaveLength(before + 1);
      expect(reads(api).at(-1)!['skip']).toBe(0);
      expect(reads(api).at(-1)!['includeInactive']).toBe(true);
      expect(reads(api).at(-1)!['filters']).toEqual(['CreatedById = me()', 'CreditLimit >= 500000']);
      expect(location.urlChanges).toHaveLength(changes + 1);
      expect(address()).not.toContain('page=');
      expect(address()).toContain('inactive=1');
      expect(address()).toContain('x.mine=1');
      expect(address()).toContain('x.credit=high');
      expect(await page.getFilterCount()).toBe('3');
      expect(events(rig, 'tm.search.filter-applied')).toEqual([{ kind: 'custom' }, { kind: 'inactive' }]);
      expect(await page.getFilters()).toBeNull();
      expect(document.activeElement).toBe(host()!.querySelector('[data-tm-filters]'));
    });

    it('sends a named switch in the named filters', async () => {
      const { api, page } = await open('/17/customers', { customer: DECLARED });
      const filters = await page.openFilters();
      await (await filters.getCustomSwitch('shared'))!.toggle();
      await filters.apply();
      await resettle();
      expect(address()).toBe('/17/customers?x.shared=1');
      expect(reads(api).at(-1)!['namedFilters']).toEqual(['shared-with-me']);
      expect(reads(api).at(-1)!['filters']).toBeUndefined();
    });

    it('discards its staged edits on a dismissal', async () => {
      const { api, page } = await open('/17/customers', { customer: DECLARED });
      const before = reads(api).length;
      let filters = await page.openFilters();
      // Active only is on while inactive rows are left out, as they are by default.
      expect(await (await filters.getActiveOnly())!.isChecked()).toBe(true);
      await (await filters.getActiveOnly())!.toggle();
      expect(await (await filters.getActiveOnly())!.isChecked()).toBe(false);
      press(document.activeElement!, 'Escape');
      await tmSettleUntil(() => document.querySelector('tm-search-filters-form') === null, 'the popup closes');
      expect(document.activeElement).toBe(host()!.querySelector('[data-tm-filters]'));
      filters = await page.openFilters();
      expect(await (await filters.getActiveOnly())!.isChecked()).toBe(true);
      expect(reads(api)).toHaveLength(before);
      expect(address()).toBe('/17/customers');
    });

    it('disables Apply only after a completed check that found problems', async () => {
      const { page } = await open('/17/customers');
      const discover = TestBed.inject(TmFakeDiscover);
      discover.respond((request) => ({
        diagnostics: request.filters?.[0]?.startsWith('Nope') === true ? [{ clause: 'filters[0]', code: 'QX2001', start: 0, length: 4, arguments: { name: 'Nope' } }] : [],
        parameters: [],
        paths: [],
        usesAggregation: false,
      }));
      discover.fail('offline');
      const filters = await page.openFilters();
      const editor = (await filters.getEditor())!;
      await editor.setValue('Nope = 1');
      // A check that could not run found nothing: Apply stays enabled.
      await tmSettleUntil(() => discover.requests().length === 1 && document.querySelector('tm-expression-editor')?.textContent?.includes('offline') === true, 'the check fails offline');
      expect(applyButton()!.disabled).toBe(false);
      discover.fail(null);
      await editor.setValue('Nope = 1 ');
      await tmSettleUntil(() => applyButton()!.disabled, 'the check finds a problem');
      await editor.setValue('CreditLimit > 0');
      await tmSettleUntil(() => !applyButton()!.disabled, 'the check finds none');
    });

    it('lists an order on a hidden column as a chip whose removal goes back to the default order', async () => {
      const { api, page } = await open('/17/customers?order=CreditLimit:desc');
      const filters = await page.openFilters();
      expect(await filters.getAppliedLabels()).toEqual([expect.stringMatching(/^Ordered by .+, descending$/)]);
      const chip = (await (await filters.getApplied())!.getChips())[0]!;
      await chip.remove();
      await filters.apply();
      await resettle();
      expect(address()).toBe('/17/customers');
      expect(reads(api).at(-1)!['orderBy']).toBe('Code');
    });

    it("opens from an invalid filter's Edit filter with the expression's editor focused", async () => {
      const { page } = await open(() => '/17/customers' + tmSearchTestHash('Bogus > 0'), {
        respond: () => {
          throw invalid('filters[0]', 0, 5);
        },
      });
      expect(await page.isFiltersInvalid()).toBe(true);
      expect(await page.getFiltersName()).toBe('Filters, 1 active, the filter expression is not valid');
      await page.clickStateAction('Edit filter');
      await tmSettleUntil(() => document.activeElement?.closest('tm-expression-editor') != null, 'the editor takes focus');
      expect(await page.getFilters()).not.toBeNull();
    });

    it("lists the column filters as chips, and edits one in place, with Back to the sections", async () => {
      const { page } = await open('/17/customers');
      const filter = await page.openColumnFilter('Code');
      await (await filter.getTextInput())!.setValue('C-00');
      await filter.apply();
      await resettle();
      const filters = await page.openFilters();
      expect(await filters.getAppliedLabels()).toEqual([expect.stringContaining('C-00')]);
      const chip = (await (await filters.getApplied())!.getChips())[0]!;
      await chip.activate();
      expect(await filters.getColumnFilter()).not.toBeNull();
      await filters.back();
      expect(await filters.getColumnFilter()).toBeNull();
      expect(await filters.getAppliedLabels()).toEqual([expect.stringContaining('C-00')]);
    });

    it('leaves one gap between Add column filter and Advanced', async () => {
      // The theme's tokens, so the popup's sections have their gap: without it it is none, and an extra item between
      // the two would move nothing.
      onTestFinished(tmUseTokens());
      const { page } = await open('/17/customers');
      await page.openFilters();
      await tmAnimationsEnded();
      const add = document.querySelector('[data-tm-filters-add]')!;
      const advanced = document.querySelector('[data-tm-filters-advanced]')!.closest('.tm-search-filters__section')!;
      expect(tmGapOf(add.parentElement!, 'block')).toBe(16);
      expect(tmSpaceBetween(add, advanced, 'block')).toBeCloseTo(16, 1);
    });

    it('adds a column filter from Add column filter, staged until Apply', async () => {
      const { api, page } = await open('/17/customers');
      const before = reads(api).length;
      const filters = await page.openFilters();
      expect(await filters.getAddableColumns()).toEqual(['Code', 'Name', 'Currency']);
      const added = await filters.addColumnFilter('Name');
      await (await added.getTextInput())!.setValue('Cust');
      await added.apply();
      expect(await filters.getColumnFilter()).toBeNull();
      expect(await filters.getAppliedLabels()).toEqual([expect.stringContaining('Cust')]);
      expect(reads(api)).toHaveLength(before);
      await filters.apply();
      await resettle();
      expect(address()).toMatch(/^\/17\/customers\?f\.Name=/);
      expect(reads(api)).toHaveLength(before + 1);
    });

    it('stages the defaults on Clear all, the first tab below sm included', async () => {
      const { api, page } = await open('/17/customers?tab=open&inactive=1&x.mine=1', { width: 'xs', customer: DECLARED });
      expect(reads(api).at(-1)!['includeInactive']).toBe(true);
      const filters = await page.openFilters();
      await filters.clearAll();
      expect(await (await filters.getActiveOnly())!.isChecked()).toBe(true);
      expect(await (await filters.getCustomSwitch('mine'))!.isChecked()).toBe(false);
      expect(await (await filters.getTabs())!.getCheckedLabel()).toBe('All');
      await filters.apply();
      await resettle();
      expect(address()).toBe('/17/customers');
      expect(reads(api).at(-1)!['filters']).toBeUndefined();
    });

    it("shows the chunk's error view when its code does not load, once the recovery reload declined it as a page's chunk, whose Try again leaves the next press to load it", async () => {
      const lost = new Error('The panels could not be made.');
      failFiltersLoads(lost);
      // A recovery that declines, recording what it was asked.
      const reload = vi.fn(() => false);
      const { rig } = await open('/17/customers', { providers: [{ provide: ɵTmChunkRecovery, useValue: { reload, ɵlanded: () => undefined } }] });
      const before = reported(rig);
      const button = host()!.querySelector<HTMLButtonElement>('[data-tm-filters]')!;
      button.click();
      await tmSettleUntil(() => host()!.querySelector('.tm-search-host__region tm-route-error') !== null, 'the error view shows');
      expect(reload).toHaveBeenCalledExactlyOnceWith(lost, 'lazy');
      expect(document.querySelector('tm-search-filters-form')).toBeNull();
      expect(reported(rig) - before).toBe(1);

      host()!.querySelector<HTMLButtonElement>('.tm-search-host__region tm-route-error button')!.click();
      await tmSettleUntil(() => rowTexts().length === 3, 'Try again shows the rows');
      expect(host()!.querySelector('.tm-search-host__region tm-route-error')).toBeNull();
      button.click();
      await tmSettleUntil(() => document.querySelector('tm-search-filters-form') !== null, 'the next press opens the popup');
    });

    it("reports a fault of its first render, past its code's load, with no error view", async () => {
      const panels = ɵtmSearchChunks.filters;
      ɵtmSearchChunks.filters = () => Promise.resolve(TmTestFaultyPanels as never);
      onTestFinished(() => {
        ɵtmSearchChunks.filters = panels;
      });
      const { rig } = await open('/17/customers');
      const before = reported(rig);
      host()!.querySelector<HTMLButtonElement>('[data-tm-filters]')!.click();
      await tmSettleUntil(() => reported(rig) > before, 'the fault is reported');
      await tmSettle();
      expect(host()!.querySelector('.tm-search-host__region tm-route-error')).toBeNull();
      expect(rowTexts()).toHaveLength(3);
    });

    it('opens once on a double click that comes before its code lands', async () => {
      await open('/17/customers');
      const button = host()!.querySelector<HTMLButtonElement>('[data-tm-filters]')!;
      button.click();
      button.click();
      await tmSettleUntil(() => document.querySelector('tm-search-filters-form') !== null, 'the popup opens');
      await tmSettle();
      expect(document.querySelector('tm-search-filters-form')).not.toBeNull();
      expect(button.getAttribute('aria-expanded')).toBe('true');
    });

    it('applies on Mod+Enter in the filter expression', async () => {
      const { api, page } = await open('/17/customers');
      const filters = await page.openFilters();
      const editor = (await filters.getEditor())!;
      await editor.setValue('CreditLimit > 0');
      await editor.press(TestKey.ENTER, { control: true });
      await tmSettleUntil(() => document.querySelector('tm-search-filters-form') === null, 'the popup applies and closes');
      await resettle();
      expect(reads(api).at(-1)!['filters']).toEqual(['CreditLimit > 0']);
    });

    it('folds the filter expression under Advanced, unfolded once the query holds one', async () => {
      const { page } = await open('/17/customers');
      const folded = await page.openFilters();
      expect(await folded.isAdvancedOpen()).toBe(false);
      expect(document.querySelector('tm-search-filters-form tm-expression-editor')).toBeNull();
      // Reading the editor unfolds Advanced.
      await (await folded.getEditor())!.setValue('CreditLimit > 0');
      await folded.apply();
      await resettle();

      const unfolded = await page.openFilters();
      expect(await unfolded.isAdvancedOpen()).toBe(true);
      expect(document.querySelector('tm-search-filters-form tm-expression-editor')).not.toBeNull();
    });

    it('opens as an end drawer below sm', async () => {
      const { page } = await open('/17/customers', { width: 'xs', customer: DECLARED });
      await page.openFilters();
      expect(document.querySelector('tm-search-filters-form')?.closest('[role="dialog"]')).not.toBeNull();
      expect(document.querySelector('.tm-popover__panel tm-search-filters-form')).toBeNull();
    });
  });

  describe('the page context', () => {
    it('publishes the query, the selection and the visible rows', async () => {
      await open('/17/customers?q=cust');
      const current = contexts().current()!;
      expect(current).toEqual(
        expect.objectContaining({ kind: 'search', entity: 'acme.Customer', routeTemplate: '/:t/customers', title: 'Customers', status: 'ready' }),
      );
      expect(current.state).toEqual({ query: { q: 'cust' }, view: 'grid', list: false, selectedIds: [], selectedCount: 0 });
      expect(current.visible?.columns).toEqual(['Code', 'Name', 'Currency']);
      expect(current.visible?.rowCount).toBe(3);
      expect(current.visible?.total).toBe(3);
    });

    it("registers the host's own page actions, Export's and Import's, and those over the selection once the selection bar loads", async () => {
      const { api } = await open();
      await tmSettleUntil(() => contexts().actions().some((action) => action.id === 'search.select'), 'the selection bar loads');
      await tmSettleUntil(() => contexts().actions().some((action) => action.id === 'search.export'), 'the Export controls load');
      expect(
        contexts()
          .actions()
          .map((action) => action.id)
          .sort(),
      ).toEqual([
        'search.activate',
        'search.create',
        'search.deactivate',
        'search.delete',
        'search.export',
        'search.import',
        'search.open',
        'search.query',
        'search.refresh',
        'search.select',
        'search.set-columns',
      ]);
      await contexts().invoke('search.query', { q: 'acme', page: 1 });
      await resettle();
      expect(address()).toBe('/17/customers?q=acme');
      expect(reads(api).at(-1)).toEqual(expect.objectContaining({ search: 'acme' }));

      expect(await contexts().invoke('search.open', { id: 2 })).toEqual({ outcome: 'done', data: { opened: true } });
      await tmSettleUntil(() => address() === '/17/customers/2', 'the row opens');
    });

    it.each([
      ['a frozen tenant', new TmApiError({ kind: 'read-only', status: 403, code: 'tenant-frozen' })],
      ['a server error', new TmApiError({ kind: 'server', status: 500, code: 'server', traceId: 'trace-3' })],
    ])("shows a declared page action's refusal by %s in the error dialog, and leaves the rows", async (_, refusal) => {
      const run = vi.fn(() => Promise.reject(refusal));
      const { api } = await open('/17/customers', {
        customer: { ...CUSTOMER, pageActions: [{ id: 'acme.customer.mark', labelKey: 'Acme_Mark', run }] },
        labels: { en: { Acme_Mark: 'Mark' } },
      });
      await tmSettleUntil(() => contexts().actions().some((action) => action.id === 'acme.customer.mark'), 'the action registers');

      expect(await contexts().invoke('acme.customer.mark', {})).toEqual({ outcome: 'failed', error: refusal });
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-error-dialog-content, tm-modal-shell [role="alertdialog"]') !== null, 'the error dialog opens');
      expect(run).toHaveBeenCalledTimes(1);
      expect(reads(api)).toHaveLength(1);
      expect(rowTexts()).toHaveLength(3);
    });

    it("lets a declared page action's fault that is not an API error reach the dispatcher", async () => {
      const fault = new TypeError('boom');
      await open('/17/customers', {
        customer: { ...CUSTOMER, pageActions: [{ id: 'acme.customer.mark', labelKey: 'Acme_Mark', run: () => Promise.reject(fault) }] },
        labels: { en: { Acme_Mark: 'Mark' } },
      });
      await tmSettleUntil(() => contexts().actions().some((action) => action.id === 'acme.customer.mark'), 'the action registers');

      expect(await contexts().invoke('acme.customer.mark', {})).toEqual({ outcome: 'failed', error: fault });
      await tmSettle();
      expect(document.querySelector('tm-modal-shell')).toBeNull();
    });
  });
});

describe('the search strings', () => {
  /**
   * The key paths of a string tree.
   *
   * @param tree - The tree.
   * @param prefix - The path so far.
   * @returns The paths, sorted.
   */
  function keyPaths(tree: Readonly<Record<string, unknown>>, prefix = ''): string[] {
    return Object.entries(tree)
      .flatMap(([key, value]) => (typeof value === 'string' ? [`${prefix}${key}`] : keyPaths(value as Record<string, unknown>, `${prefix}${key}.`)))
      .sort();
  }

  /** The search page's English tables, each with the scope its Arabic sits under. */
  const tables = [
    ['search', ɵTM_SEARCH_STRINGS_EN],
    ['searchFilters', ɵTM_SEARCH_FILTERS_STRINGS_EN],
    ['searchColumns', ɵTM_SEARCH_COLUMNS_STRINGS_EN],
    ['searchTiles', ɵTM_SEARCH_TILES_STRINGS_EN],
    ['searchTree', ɵTM_SEARCH_TREE_STRINGS_EN],
    ['searchBulk', ɵTM_SEARCH_BULK_STRINGS_EN],
    ['searchPicker', ɵTM_SEARCH_PICKER_STRINGS_EN],
    ['searchDrill', ɵTM_SEARCH_DRILL_STRINGS_EN],
  ] as const;

  it.each(tables)('have an Arabic for every English key under %s, and no other', (scope, english) => {
    expect(keyPaths(TM_SEARCH_STRINGS_AR[scope] as Record<string, unknown>)).toEqual(keyPaths(english));
  });

  it.each(tables)("take the English messages' arguments in Arabic under %s", (scope, english) => {
    const argumentsOf = (message: string): string[] => [...new Set([...message.matchAll(/\{(\w+)/g)].map((match) => match[1]!))].sort();
    const arabic = TM_SEARCH_STRINGS_AR[scope] as Record<string, string>;
    for (const [key, message] of Object.entries(english)) {
      expect([key, argumentsOf(arabic[key]!)]).toEqual([key, argumentsOf(message)]);
    }
  });
});
