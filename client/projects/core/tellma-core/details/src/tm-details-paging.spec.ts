// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { Router } from '@angular/router';
import { TmApiError, type TmEntityDescriptor, type TmJsonObject, TmPageActions, type TmQueryRowSet, type TmSearchSnapshot, TmUrls } from '@tellma/core';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { TmDetailsPageHarness, TmPageContextHarness, type TmFakeApiCall } from '@tellma/core-testing';
import { TmConfirmHarness } from '@tellma/core-ui-testing';
import { page as browser } from 'vitest/browser';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmLoadTestPage, tmSettle, tmSettleUntil, tmWaitUntil, TmTestPage } from '../../src/routes/tm-app.testing.util';
import { tmSearchTestReturnLoads } from '../../search/src/tm-search.testing.util';
import { injectTmDetails } from './tm-details-context';
import { TmDetailsController, ɵtmDetailsPagingLoader } from './tm-details-controller';
import {
  tmDetailsMaxPage,
  tmDetailsPageIds,
  tmDetailsPageSize,
  tmDetailsPageTake,
  tmDetailsPageTotal,
  tmDetailsPagerView,
} from './tm-details-paging';

// Paging through search results: the arithmetic (page size, last page,
// take, totals, ids and where each arrow goes), then the pager over the
// customers' search page: steps within a page pushing one entry per
// record, a step across an edge reading the next page through the list's
// own request, Back across that edge reading the entry's page again with the
// pager in place, an edge read that is held, fails or finds no rows, a stale
// mark kept through a step, a drill-through list's URL on a crossed page, a
// delete that returns to the drill-through list the record came from, a
// jump to the list's entry adopting the snapshot that supersedes it, paging
// within the ids of a snapshot with no request, a neighbour deleted since
// the search, and fast steps where only the last read lands. The pager's own
// code loads for a record that carries a list alone, and while it is late,
// or when it fails, the page keeps its Refresh.

/** The page key the customers' search page remembers its snapshot under. */
const FROM = '/17/customers';

/** The customers the search answers: 293 of them, ordered by code. */
const ALL = Array.from({ length: 293 }, (_, index) => ({ Id: index + 1, Code: `C-${String(index + 1).padStart(3, '0')}`, Name1: `Customer ${index + 1}` }));

/** A layout that shows the record's name, and keeps its latest instance for the test. */
@Component({
  selector: 'tm-test-paging-layout',
  template: `<p class="tm-test-paging__name">{{ details.entity()?.['name1'] ?? '' }}</p>`,
})
class TmTestPagingLayout {
  /** The latest instance. */
  static latest: TmTestPagingLayout | null = null;

  /** The record. */
  readonly details = injectTmDetails<TmJsonObject>();

  /** Keeps itself for the test. */
  constructor() {
    TmTestPagingLayout.latest = this;
  }
}

/**
 * A customer as `customers/get` returns it.
 *
 * @param id - The customer's id.
 * @returns The result.
 */
function customer(id: number): TmJsonObject {
  return {
    entities: [{ id, code: `C-${String(id).padStart(3, '0')}`, name1: `Customer ${id}`, isActive: true, modifiedAt: '2026-11-20T08:00:00.0000000+00:00' }],
    related: {},
    extras: { permissions: [] },
  };
}

/**
 * The answer of a query over the customers: the page the body's skip and
 * take name, each row's terms in the select's order, and the count.
 *
 * @param call - The query's call.
 * @returns The answer.
 */
function answer(call: TmFakeApiCall): TmJsonObject {
  const body = call.body as TmJsonObject;
  const terms = String(body['select']).split(',');
  const skip = Number(body['skip'] ?? 0);
  const take = Number(body['take'] ?? ALL.length);
  const rows: TmQueryRowSet = {
    columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
    rows: ALL.slice(skip, skip + take).map((row) => terms.map((term) => (row as Readonly<Record<string, unknown>>)[term] ?? null) as never),
  };
  return { rows, count: ALL.length } as unknown as TmJsonObject;
}

/**
 * A snapshot of the search results the test writes itself, as a search page
 * with no rows request leaves it: a tree shown roots first.
 *
 * @param ids - The shown rows' ids.
 * @returns The snapshot.
 */
function unpaged(ids: readonly number[]): TmSearchSnapshot {
  return {
    entity: 'acme.Customer',
    query: {},
    canonical: FROM,
    request: null,
    result: { set: { columns: [], rows: [] }, total: ids.length, capped: false },
    ids,
    selection: [],
    highlight: null,
  };
}

/** A descriptor whose key is `Id`, as far as the ids read it. */
const KEYED = { key: { property: 'Id' } } as unknown as TmEntityDescriptor;

/**
 * A snapshot of one page of results read through a request.
 *
 * @param page - The 1-based page.
 * @param ids - The page's ids.
 * @param total - The total.
 * @param capped - Whether the total is a lower bound.
 * @param size - The page size.
 * @returns The snapshot.
 */
function paged(page: number, ids: readonly number[], total: number | null, capped = false, size = 50): TmSearchSnapshot {
  return {
    ...unpaged(ids),
    query: page > 1 ? { page } : {},
    request: { route: 'customers/query', body: { select: 'Id', skip: (page - 1) * size, take: size, includeCount: true } },
    result: { set: { columns: [], rows: [] }, total, capped },
  };
}

/**
 * Rows with a key column.
 *
 * @param ids - The rows' ids.
 * @returns The rows.
 */
function rowsOf(ids: readonly number[]): TmQueryRowSet {
  return {
    columns: [
      { name: 'Code', type: 'String', nullable: true, groupingKey: false, path: ['Code'] },
      { name: 'Id', type: 'Int32', nullable: false, groupingKey: false, path: ['Id'] },
    ],
    rows: ids.map((id) => [`C-${id}`, id] as never),
  };
}

describe('paging arithmetic', () => {
  it('reads the page size from the skip over the pages before, else the first page’s take, else the ids', () => {
    expect(tmDetailsPageSize(paged(3, [101], 293))).toBe(50);
    expect(tmDetailsPageSize(paged(1, [1], 293, false, 25))).toBe(25);
    expect(tmDetailsPageSize(unpaged([5, 6, 7]))).toBe(3);
  });

  it('serves pages up to the skip window, the last one reading what is left of it', () => {
    expect(tmDetailsMaxPage(50, 10000)).toBe(200);
    expect(tmDetailsMaxPage(30, 10000)).toBe(334);
    expect(tmDetailsPageTake(2, 50, 10000)).toBe(50);
    expect(tmDetailsPageTake(334, 30, 10000)).toBe(10);
    expect(tmDetailsPageTake(200, 50, 10000)).toBe(50);
  });

  it('takes the count as the total, a short page as exact whatever the count said, and a capped count as a lower bound', () => {
    expect(tmDetailsPageTotal(50, 50, { rows: rowsOf(Array.from({ length: 50 }, (_, i) => i)), count: 293 })).toEqual({ total: 293, capped: false });
    expect(tmDetailsPageTotal(250, 50, { rows: rowsOf([1, 2, 3]), count: 10000, countCapped: true })).toEqual({ total: 253, capped: false });
    expect(tmDetailsPageTotal(50, 50, { rows: rowsOf(Array.from({ length: 50 }, (_, i) => i)), count: 10000, countCapped: true })).toEqual({
      total: 10000,
      capped: true,
    });
    expect(tmDetailsPageTotal(0, 50, { rows: rowsOf([1, 2]) })).toEqual({ total: 2, capped: false });
    expect(tmDetailsPageTotal(50, 50, { rows: rowsOf(Array.from({ length: 50 }, (_, i) => i)) })).toEqual({ total: null, capped: false });
  });

  it('reads the ids from the rows’ key column, and none when the select carries no key', () => {
    expect(tmDetailsPageIds(KEYED, rowsOf([4, 9]))).toEqual([4, 9]);
    expect(tmDetailsPageIds(KEYED, { columns: [{ name: 'Code', type: 'String', nullable: true, groupingKey: false, path: ['Code'] }], rows: [['C-1']] })).toEqual([]);
  });

  it('places the record by the page’s skip and its index, steps within the page, and crosses an edge while a neighbour page exists', () => {
    const page2 = Array.from({ length: 50 }, (_, i) => 51 + i);
    expect(tmDetailsPagerView(paged(2, page2, 293), 52, 10000)).toEqual({ index: 1, position: 52, total: 293, capped: false, previous: 'within', next: 'within' });
    expect(tmDetailsPagerView(paged(2, page2, 293), 51, 10000)).toMatchObject({ position: 51, previous: 'edge', next: 'within' });
    expect(tmDetailsPagerView(paged(2, page2, 293), 100, 10000)).toMatchObject({ position: 100, previous: 'within', next: 'edge' });
    // A long key's id as its decimal text names the same record.
    expect(tmDetailsPagerView(paged(2, page2, 293), '52' as never, 10000)).toMatchObject({ position: 52 });
  });

  it('stops at the first page, the last record of an exact total and the skip window, but crosses a capped total', () => {
    expect(tmDetailsPagerView(paged(1, [1, 2], 293), 1, 10000)).toMatchObject({ previous: null, next: 'within' });
    expect(tmDetailsPagerView(paged(6, [251, 252, 253], 253), 253, 10000)).toMatchObject({ position: 253, next: null });
    expect(tmDetailsPagerView(paged(6, [251, 252, 253], 253, true), 253, 10000)).toMatchObject({ next: 'edge' });
    expect(tmDetailsPagerView(paged(200, [9999, 10000], 10000, true), 10000, 10000)).toMatchObject({ next: null });
  });

  it('pages only within the ids with no request, and shows no position for a record the snapshot does not hold', () => {
    expect(tmDetailsPagerView(unpaged([5, 6, 7]), 5, 10000)).toMatchObject({ position: 1, previous: null, next: 'within' });
    expect(tmDetailsPagerView(unpaged([5, 6, 7]), 7, 10000)).toMatchObject({ position: 3, previous: 'within', next: null });
    expect(tmDetailsPagerView(unpaged([5, 6, 7]), 9, 10000)).toEqual({ index: -1, position: null, total: 3, capped: false, previous: null, next: null });
  });
});

describe('the details pager', () => {
  let rig: TmEntityRig;
  /** The customers deleted since the search. */
  let gone: Set<number>;
  /** How long each customer read takes on the page's clock, in milliseconds; zero answers at once. */
  let delay: number;

  /** Starts the app with the customers' search page and their reads. */
  async function start(): Promise<void> {
    rig = await tmEntityRig({
      access: { securables: ['Read', 'Save', 'Delete'].map((action) => ({ resource: 'acme.Customer', action, hasFilter: false, hasDirectGrant: true })) },
      customer: { columns: ['Code', 'Name'], orderBy: 'Code' },
    });
    rig.api.respond('customers/get', (call: TmFakeApiCall) => {
      const id = (call.body as { readonly id: number }).id;
      if (gone.has(id)) {
        throw new TmApiError({ kind: 'not-found', status: 404, code: 'not-found' });
      }
      return delay === 0 ? customer(id) : new Promise((resolve) => setTimeout(() => resolve(customer(id)), delay));
    });
    rig.api.respond('customers/query', answer);
    // The router hears the history's steps, as a browser's Back.
    TestBed.inject(Router).setUpLocationChangeListener();
  }

  /** The page's harness. */
  function page(): Promise<TmDetailsPageHarness> {
    return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmDetailsPageHarness);
  }

  /**
   * Whether a customer shows, landed.
   *
   * @param id - The customer's id.
   * @returns Whether it does.
   */
  function shows(id: number): boolean {
    const details = TmTestPagingLayout.latest?.details;
    return details?.status() === 'ready' && details.entity()?.['id'] === id;
  }

  /**
   * Waits for a customer to land, with the pager drawn.
   *
   * @param id - The customer's id.
   */
  async function landed(id: number): Promise<void> {
    await tmSettleUntil(() => shows(id) && document.querySelector('tm-details-pager tm-pager') !== null, `customer ${id} lands with its pager`);
  }

  /** The search page's canonical URL on a page. */
  function listOn(pageNumber: number): string {
    return TestBed.inject(TmUrls).search('acme.Customer', pageNumber > 1 ? { page: pageNumber } : {});
  }

  /** The search snapshot as remembered. */
  function snapshot(): TmSearchSnapshot | undefined {
    return TestBed.inject(TmPageState).recall<TmSearchSnapshot>(tmPageStateKey(FROM));
  }

  /** The bodies of the page reads so far. */
  function queries(): TmJsonObject[] {
    return rig.api
      .calls()
      .filter((call) => call.route === 'customers/query')
      .map((call) => call.body as TmJsonObject);
  }

  /**
   * Opens the search page on a page and waits for its rows.
   *
   * @param pageNumber - The page.
   */
  async function search(pageNumber: number): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(listOn(pageNumber));
    await tmSettleUntil(() => {
      const region = document.querySelector('tm-search-host .tm-search-host__region');
      // The rows show in the grid or, at this width, the tiles; the pager counts them either way.
      const counted = document.querySelector('tm-search-host .tm-pager__fraction')?.textContent?.includes('293') === true;
      return region !== null && region.getAttribute('aria-busy') !== 'true' && counted;
    }, 'the search page settles');
    // The page remembers itself, which a row's pager reads, once its return's code has loaded.
    await tmSearchTestReturnLoads();
  }

  /**
   * Opens a row of the search page as its open does, and waits for it to land.
   *
   * @param id - The row's id.
   */
  async function openRow(id: number): Promise<void> {
    await TestBed.inject(TmPageActions).invoke('search.open', { id }, 'user');
    await landed(id);
  }

  /**
   * Opens a record with the search page's state, as a link from it does.
   *
   * @param id - The record's id.
   * @param tmPage - The list page the record's entry belongs to.
   */
  async function openWithState(id: number, tmPage = 1): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(`/17/customers/${id}`, { state: { tmFrom: FROM, tmPage } });
    await tmSettleUntil(() => shows(id) && document.querySelector('tm-details-pager') !== null, `customer ${id} lands with its pager`);
  }

  /** Presses the pager's next arrow and waits for the record after it. */
  async function next(id: number): Promise<void> {
    await (await (await page()).getPager())!.next();
    await landed(id);
  }

  /**
   * Steps Back through the history and waits for the record there.
   *
   * @param id - The record's id.
   */
  async function back(id: number): Promise<void> {
    TestBed.inject(Location).back();
    await landed(id);
  }

  /** What the pager shows, such as "52 / 293", once it shows. */
  async function position(): Promise<string | null> {
    await tmSettleUntil(() => document.querySelector('tm-details-pager .tm-pager__fraction') !== null, 'the pager shows its position');
    return (await (await page()).getPager())!.getStatusText();
  }

  /** The viewport before the test widened it, restored after it. */
  let viewport: readonly [number, number];

  beforeEach(async () => {
    TmTestPagingLayout.latest = null;
    gone = new Set();
    delay = 0;
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPagingLayout));
    // The pager is drawn from sm up: a phone's toolbar has no room for it.
    viewport = [window.innerWidth, window.innerHeight];
    await browser.viewport(1280, 900);
    await start();
  });

  afterEach(async () => {
    vi.useRealTimers();
    tmLoadTestPage.mockImplementation(() => Promise.resolve(TmTestPage));
    await browser.viewport(...viewport);
  });

  it('steps from record 52 of 293 to page 3 and Backs through every record to the list, highlighted', async () => {
    await search(2);
    await openRow(52);
    expect(await position()).toBe('52 / 293');
    expect(await (await page()).getCrumbHref()).toBe(listOn(2));
    const listReads = queries().length;

    // --- 48 steps within page 2, one history entry each, then the 49th across the edge ---
    for (let id = 53; id <= 101; id++) {
      await next(id);
    }
    expect(queries().slice(listReads)).toEqual([expect.objectContaining({ skip: 100, take: 50, includeCount: true })]);
    expect(await position()).toBe('101 / 293');
    expect(snapshot()).toMatchObject({ query: { page: 3 }, canonical: listOn(3), supersedes: listOn(2), highlight: 101 });
    expect(await (await page()).getCrumbHref()).toBe(listOn(3));

    // --- Back across the edge: record 100 at once, and page 2 read again ---
    await back(100);
    await tmSettleUntil(() => snapshot()?.query.page === 2, 'page 2 is read again');
    expect(queries().slice(listReads + 1)).toEqual([expect.objectContaining({ skip: 50, take: 50, includeCount: true })]);
    expect(snapshot()).toMatchObject({ canonical: listOn(2), highlight: 100 });
    expect(snapshot()?.supersedes).toBeUndefined();
    expect(await position()).toBe('100 / 293');

    // --- 48 more Backs reach record 52, and one more the list on page 2, with record 52 highlighted ---
    for (let id = 99; id >= 52; id--) {
      await back(id);
    }
    expect(queries()).toHaveLength(listReads + 2);
    TestBed.inject(Location).back();
    await tmSettleUntil(() => TestBed.inject(Location).path() === listOn(2) && document.querySelector('tm-search-host') !== null, 'the list returns');
    await tmSettle();
    expect(snapshot()).toMatchObject({ canonical: listOn(2), highlight: 52 });
  }, 120_000);

  it('steps within the page pushing one entry per record, says the record’s name, and reports each step', async () => {
    await search(1);
    await openRow(3);
    const location = TestBed.inject(Location) as unknown as Location & { readonly _history: readonly unknown[] };
    const entries = location._history.length;

    await next(4);
    expect(location._history).toHaveLength(entries + 1);
    expect(location.getState()).toEqual(expect.objectContaining({ tmFrom: FROM, tmPage: 1 }));
    expect(snapshot()?.highlight).toBe(4);
    await tmSettleUntil(() => document.querySelector('.tm-details__live')?.textContent?.includes('Customer 4') === true, 'the name is said');

    // The page action steps too, as Alt+PageUp does.
    const actions = TestBed.inject(TmPageContextHarness);
    expect(actions.action('details.previous')).toMatchObject({ shortcut: 'Alt+PageUp' });
    expect(actions.action('details.next')).toMatchObject({ shortcut: 'Alt+PageDown' });
    expect(await actions.invoke('details.previous')).toEqual({ outcome: 'done' });
    await landed(3);
    expect(await position()).toBe('3 / 293');
    expect(
      rig.telemetry
        .recent()
        .filter((item) => item.name === 'tm.details.page')
        .map((item) => item.props),
    ).toEqual([
      { direction: 'next', crossedPage: false },
      { direction: 'previous', crossedPage: false },
    ]);
  });

  it('keeps the pager in place on a Back across an edge while the entry’s page is read again', async () => {
    await search(2);
    await openRow(100);
    await next(101);
    const reads = queries().length;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    rig.api.respond('customers/query', (call: TmFakeApiCall) => held.then(() => answer(call)));

    // --- Record 100 shows at once, and the pager stands at it rather than blinking out ---
    await back(100);
    expect(queries()).toHaveLength(reads + 1);
    expect([await (await page()).isPagerShown(), await position()]).toEqual([true, '100 / 293']);

    // --- Page 2 lands, and the pager stays at the record ---
    release();
    await tmSettleUntil(() => snapshot()?.query.page === 2, 'page 2 is read again');
    expect(await position()).toBe('100 / 293');
  });

  it('stands on the record a Forward reaches while a Back’s page is read, its arrows live once the read lets go', async () => {
    await search(2);
    await openRow(100);
    await next(101);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    rig.api.respond('customers/query', (call: TmFakeApiCall) => held.then(() => answer(call)));
    await back(100);

    // --- Forward before page 2 lands: record 101, on the page-3 snapshot it belongs to ---
    TestBed.inject(Location).forward();
    await landed(101);
    expect(await position()).toBe('101 / 293');

    // --- The abandoned read settles, and leaves the pager and its actions on record 101 ---
    release();
    await held;
    await tmSettle();
    expect([await (await page()).isPagerShown(), await position()]).toEqual([true, '101 / 293']);
    const actions = TestBed.inject(TmPageContextHarness);
    expect([actions.action('details.previous')?.enabled(), actions.action('details.next')?.enabled()]).toEqual([true, true]);
    expect(snapshot()).toMatchObject({ query: { page: 3 }, highlight: 101 });
  });

  it('hides the pager on a second Back during a Back’s page read, then stands on its record once the page lands', async () => {
    await search(2);
    await openRow(99);
    await next(100);
    await next(101);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    rig.api.respond('customers/query', (call: TmFakeApiCall) => held.then(() => answer(call)));
    await back(100);
    expect(await position()).toBe('100 / 293');

    // --- Record 99 is not next to the page-3 snapshot's edge, so no position shows until page 2 lands ---
    TestBed.inject(Location).back();
    await tmSettleUntil(() => shows(99), 'customer 99 lands');
    expect(await (await page()).isPagerShown()).toBe(false);

    release();
    await tmSettleUntil(() => snapshot()?.query.page === 2, 'page 2 is read again');
    expect(await position()).toBe('99 / 293');
    expect(snapshot()?.highlight).toBe(99);
  });

  it('moves the position on an edge step at once, and refuses another step until the page lands', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), paged(1, ALL.slice(0, 50).map((row) => row.Id), 293));
    await openWithState(50);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    rig.api.respond('customers/query', (call: TmFakeApiCall) => held.then(() => answer(call)));
    const pager = (await (await page()).getPager())!;

    await pager.next();
    await tmSettleUntil(() => queries().length === 1, 'page 2 is read');
    expect(await pager.getStatusText()).toBe('51 / 293');
    // The arrows stay put, so the layout holds, but a press, a shortcut or the assistant is refused.
    await pager.next();
    expect(await TestBed.inject(TmPageContextHarness).invoke('details.next')).toEqual({ outcome: 'refused', reason: 'disabled' });
    expect(await TestBed.inject(TmPageContextHarness).invoke('details.previous')).toEqual({ outcome: 'refused', reason: 'disabled' });
    expect([queries().length, await pager.getStatusText()]).toEqual([1, '51 / 293']);

    release();
    await landed(51);
    expect(queries()).toHaveLength(1);
    expect(await position()).toBe('51 / 293');
  });

  it('blocks an arrow whose page read fails or finds no rows, going nowhere', async () => {
    // Record 51 is alone on its page here, so both arrows cross an edge.
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), paged(2, [51], 293));
    await openWithState(51, 2);
    rig.api.respond('customers/query', (call: TmFakeApiCall) => {
      if ((call.body as TmJsonObject)['skip'] === 100) {
        throw new TmApiError({ kind: 'unavailable', status: 503, code: 'unavailable' });
      }
      return { rows: { columns: [{ name: 'Id', type: 'Int32', nullable: false, groupingKey: false, path: ['Id'] }], rows: [] }, count: 293 } as unknown as TmJsonObject;
    });
    const location = TestBed.inject(Location);
    const path = location.path();
    const pager = (await (await page()).getPager())!;
    expect([await pager.getStatusText(), await pager.isPreviousDisabled(), await pager.isNextDisabled()]).toEqual(['51 / 293', false, false]);

    // --- A failed read of page 3 blocks Next ---
    await pager.next();
    await tmSettleUntil(() => document.querySelector<HTMLButtonElement>('tm-details-pager .tm-pager__next')?.disabled === true, 'Next is blocked');
    // --- An empty read of page 1 blocks Previous ---
    await pager.previous();
    await tmSettleUntil(() => document.querySelector<HTMLButtonElement>('tm-details-pager .tm-pager__previous')?.disabled === true, 'Previous is blocked');

    expect(queries().map((body) => body['skip'])).toEqual([100, 0]);
    expect([location.path(), await pager.getStatusText(), shows(51)]).toEqual([path, '51 / 293', true]);
    expect(snapshot()).toMatchObject({ query: { page: 2 }, ids: [51] });
  });

  it('keeps a stale mark on the snapshot through a step within its page', async () => {
    const pageState = TestBed.inject(TmPageState);
    pageState.remember(tmPageStateKey(FROM), paged(1, ALL.slice(0, 50).map((row) => row.Id), 293));
    pageState.markStale({ tenantId: 17 });
    await openWithState(3);

    await next(4);
    // The list still refetches its rows on return, though the step remembered the highlight.
    expect([snapshot()?.highlight, pageState.isStale(tmPageStateKey(FROM))]).toEqual([4, true]);
  });

  it('gives a drill-through list’s snapshot crossed onto another page the list’s own URL on that page', async () => {
    const urls = TestBed.inject(TmUrls);
    const list = urls.list('customers', { filter: 'CreditLimit > 0' });
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), { ...paged(1, ALL.slice(0, 50).map((row) => row.Id), 293), canonical: list });
    await openWithState(50);

    await next(51);
    expect(snapshot()).toMatchObject({ query: { page: 2 }, canonical: urls.list('customers', { filter: 'CreditLimit > 0' }, { page: 2 }), supersedes: list, highlight: 51 });
  });

  it('replaces a deleted record’s page with the drill-through list it was opened from, where its crumb leads', async () => {
    const urls = TestBed.inject(TmUrls);
    const list = urls.list('customers', { filter: 'CreditLimit > 0' });
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), { ...paged(1, ALL.slice(0, 50).map((row) => row.Id), 293), canonical: list });
    await openWithState(5);
    expect(TmTestPagingLayout.latest).not.toBeNull();
    rig.api.respond('customers/delete', null);

    await (await (await page()).openActions()).clickItem('Delete');
    // The question opens once the action's code has loaded.
    await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
    await (await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness)).choose('Delete');
    await tmSettleUntil(() => TestBed.inject(Router).url === list, 'the list replaces the page');
  });

  it('adopts the snapshot that supersedes the list’s entry on a jump straight to it, with no request', async () => {
    await search(2);
    await openRow(100);
    await next(101);
    const reads = queries().length;

    // A jump past the record entries, to the list's own entry on page 2.
    TestBed.inject(Location).historyGo(-2);
    await tmSettleUntil(() => TestBed.inject(Location).path() === listOn(3), 'the list adopts page 3');
    await tmSettle();
    expect(queries()).toHaveLength(reads);
    expect(snapshot()).toMatchObject({ canonical: listOn(3), highlight: 101 });
  });

  it('pages within the ids of a snapshot with no request, its arrows ending at either end', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([5, 6, 7]));
    await openWithState(7);
    const pager = (await (await page()).getPager())!;
    expect([await pager.getStatusText(), await pager.isPreviousDisabled(), await pager.isNextDisabled()]).toEqual(['3 / 3', false, true]);

    await pager.previous();
    await landed(6);
    await pager.previous();
    await landed(5);
    expect([await pager.getStatusText(), await pager.isPreviousDisabled(), await pager.isNextDisabled()]).toEqual(['1 / 3', true, false]);
    expect(queries()).toEqual([]);
  });

  it('draws no pager on a header narrower than sm, where the toolbar has no room for it, and draws it again when wider', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([5, 6, 7]));
    await openWithState(6);
    await browser.viewport(500, 900);
    await tmSettleUntil(() => document.querySelector('tm-details-pager') === null, 'the pager goes below sm');
    await browser.viewport(1280, 900);
    await tmSettleUntil(() => document.querySelector('tm-details-pager') !== null, 'the pager comes back at sm');
  });

  it('keeps the pager’s slot empty for a record the snapshot does not hold', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([5, 6, 7]));
    await openWithState(9);
    expect(await (await page()).isPagerShown()).toBe(false);
  });

  it('shows the not-found state at a neighbour deleted since the search, with the pager live', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([5, 6, 7]));
    gone.add(6);
    await openWithState(5);
    const details = await page();
    await (await details.getPager())!.next();
    await tmSettleUntil(() => document.querySelector('tm-error-state') !== null, 'the not-found state shows');
    const pager = (await details.getPager())!;
    expect([await pager.getStatusText(), await pager.isNextDisabled()]).toEqual(['2 / 3', false]);

    await pager.next();
    await landed(7);
  });

  describe("while the pager's code is not in", () => {
    /** Each load asked for: what lands it with the pager's code, and what fails it. */
    let loads: { readonly land: () => Promise<void>; readonly fail: () => void }[];

    beforeEach(() => {
      loads = [];
      const { load } = ɵtmDetailsPagingLoader;
      ɵtmDetailsPagingLoader.load = () =>
        new Promise((resolve, reject) =>
          loads.push({ land: () => load().then(resolve), fail: () => reject(new Error('The chunk failed to load.')) }),
        );
      onTestFinished(() => void (ɵtmDetailsPagingLoader.load = load));
      TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([5, 6, 7]));
    });

    /** Whether Refresh and the pager show. */
    const trailing = (): readonly [boolean, boolean] => [
      document.querySelector('.tm-details__refresh') !== null,
      document.querySelector('tm-details-pager') !== null,
    ];

    /**
     * Opens a record with the search page's state, and waits for the record alone.
     *
     * @param id - The record's id.
     */
    async function openRecord(id: number): Promise<void> {
      await TestBed.inject(Router).navigateByUrl(`/17/customers/${id}`, { state: { tmFrom: FROM, tmPage: 1 } });
      await tmSettleUntil(() => shows(id), `customer ${id} lands`);
    }

    it('loads none for a record opened directly, which has its Refresh', async () => {
      await TestBed.inject(Router).navigateByUrl('/17/customers/6');
      await tmSettleUntil(() => shows(6), 'customer 6 lands');
      await tmSettle();
      expect([loads.length, trailing()]).toEqual([0, [true, false]]);
    });

    it('shows Refresh alone once the load fails, and the pager on the next record, which loads it again', async () => {
      await openRecord(5);
      expect([loads.length, trailing()]).toEqual([1, [false, false]]);
      loads[0]!.fail();
      await tmSettleUntil(() => trailing()[0], 'Refresh shows');
      expect(trailing()).toEqual([true, false]);

      await openRecord(6);
      expect(loads).toHaveLength(2);
      await loads[1]!.land();
      await landed(6);
      expect([trailing(), await position()]).toEqual([[true, true], '2 / 3']);
    });

    it('shows Refresh alone after three seconds of a load that hangs, and the pager should it land after all', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const step = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
      };
      const opened = TestBed.inject(Router).navigateByUrl('/17/customers/5', { state: { tmFrom: FROM, tmPage: 1 } });
      await tmWaitUntil(() => shows(5), () => step(0), 'customer 5 lands');
      await opened;
      await step(2_999);
      expect(trailing()).toEqual([false, false]);
      await step(1);
      expect(trailing()).toEqual([true, false]);

      // Refresh reads the record again while the pager's code is still out.
      const reads = (): number => rig.api.calls().filter((call) => call.route === 'customers/get').length;
      const before = reads();
      document.querySelector<HTMLButtonElement>('.tm-details__refresh')!.click();
      await tmWaitUntil(() => reads() > before && shows(5), () => step(0), 'customer 5 is read again');

      await loads[0]!.land();
      await tmWaitUntil(() => trailing()[1], () => step(0), 'the pager shows');
      expect(trailing()).toEqual([true, true]);
    });

    it.each([
      ['fails before its three seconds are over', 1_000, 0],
      ['fails after them, while the next one runs', 3_000, 1_000],
    ])('gives a load its own three seconds when the one before it %s', async (_, before, after) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const step = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
      };
      const show = async (id: number): Promise<void> => {
        const opened = TestBed.inject(Router).navigateByUrl(`/17/customers/${id}`, { state: { tmFrom: FROM, tmPage: 1 } });
        await tmWaitUntil(() => shows(id), () => step(0), `customer ${id} lands`);
        await opened;
      };
      await show(5);
      await step(before);
      if (after === 0) {
        loads[0]!.fail();
        await step(0);
      }
      expect(trailing()).toEqual([true, false]);

      // --- The next record's load has all of its own time, whatever becomes of the first ---
      await show(6);
      expect([loads.length, trailing()]).toEqual([2, [false, false]]);
      await step(after);
      loads[0]!.fail();
      await step(0);
      expect(trailing()).toEqual([false, false]);
      await step(2_999 - after);
      expect(trailing()).toEqual([false, false]);
      await step(1);
      expect(trailing()).toEqual([true, false]);
    });

    it('shows Refresh with the pager a late load brings while the next record’s own still runs', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const step = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
      };
      for (const id of [5, 6]) {
        const opened = TestBed.inject(Router).navigateByUrl(`/17/customers/${id}`, { state: { tmFrom: FROM, tmPage: 1 } });
        await tmWaitUntil(() => shows(id), () => step(0), `customer ${id} lands`);
        await opened;
        await step(id === 5 ? 3_000 : 0);
      }
      expect([loads.length, trailing()]).toEqual([2, [false, false]]);
      await loads[0]!.land();
      await tmWaitUntil(() => trailing()[1], () => step(0), 'the pager shows');
      expect(trailing()).toEqual([true, true]);
    });

    it('makes one pager of a hung load and the next record’s, whichever lands first', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const step = async (ms: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(ms);
        TestBed.tick();
      };
      for (const id of [5, 6]) {
        const opened = TestBed.inject(Router).navigateByUrl(`/17/customers/${id}`, { state: { tmFrom: FROM, tmPage: 1 } });
        await tmWaitUntil(() => shows(id), () => step(0), `customer ${id} lands`);
        await opened;
        await step(3_000);
      }
      expect(loads).toHaveLength(2);
      const controller = rig.router.fixture.debugElement.query(By.css('tm-details-host')).injector.get(TmDetailsController);
      await loads[1]!.land();
      await step(0);
      const pager = controller.ɵpaging();
      expect(pager).not.toBeNull();
      await loads[0]!.land();
      await step(0);
      expect(controller.ɵpaging()).toBe(pager);
    });
  });

  it('aborts the reads of fast steps, so of three nexts only the last lands', async () => {
    TestBed.inject(TmPageState).remember(tmPageStateKey(FROM), unpaged([1, 2, 3, 4, 5]));
    await openWithState(1);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
    delay = 300;
    const step = async (ms: number): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms);
      TestBed.tick();
    };
    const arrow = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>('tm-details-pager .tm-pager__next')!;

    // --- Three nexts, each before the read before it lands; the position moves on each click ---
    // Each wait holds the page's clock still (a zero advance yields a real task), so however many
    // turns a busy machine takes to start a read, no earlier read's 300 ms runs out meanwhile.
    for (const id of [2, 3, 4]) {
      arrow().click();
      await tmWaitUntil(
        () => rig.api.calls().some((call) => call.route === 'customers/get' && (call.body as { readonly id: number }).id === id),
        () => step(0),
        `the read of customer ${id} starts`,
      );
    }
    expect(document.querySelector('tm-details-pager .tm-pager__fraction')?.textContent?.trim()).toBe('4 / 5');
    // All three reads started with the clock still, so one read's delay brings every answer due.
    await step(delay);
    await tmWaitUntil(() => shows(4), () => step(0), 'customer 4 lands');

    const reads = rig.api.calls().filter((call) => call.route === 'customers/get').slice(1);
    expect(reads.map((call) => [(call.body as { readonly id: number }).id, (call.options as { readonly signal?: AbortSignal }).signal?.aborted])).toEqual([
      [2, true],
      [3, true],
      [4, false],
    ]);
    expect(TmTestPagingLayout.latest!.details.entity()?.['name1']).toBe('Customer 4');
  });
});
