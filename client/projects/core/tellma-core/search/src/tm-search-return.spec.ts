// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmId, TmJsonObject, TmPlanRow, TmQueryRowSet, TmSearchQuery, TmTelemetry } from '@tellma/core';

import type { TmSearchShown } from './tm-search-grid-page';
import type { TmSearchResult } from './tm-search-read';
import type { TmSearchRequest } from './tm-search-request';
import { tmSearchCovers, ɵtmSearchRemembered, ɵtmSearchRestore, ɵtmSearchSnapshot, type ɵTmSearchPage } from './tm-search-return';
import type { ɵTmSearchTreeModel } from './tm-search-tree-model';

// The return's pure rules: whether remembered rows carry a select's terms,
// when a snapshot's rows answer the query a page returns to, the result a
// return restores, and what a page remembers of itself.

/** The canonical URL the snapshots below were written under. */
const CANONICAL = '/app/101/centers?q=jed';

/**
 * Rows read under columns of these names.
 *
 * @param names - The columns' names.
 * @returns The rows.
 */
function read(...names: string[]): TmQueryRowSet {
  return { columns: names.map((name) => ({ name, type: 'String', nullable: true, groupingKey: false })), rows: [] };
}

/**
 * A request for centers.
 *
 * @param body - The body's members beside a select of `Id,Code,Name`.
 * @param tree - The tree's form.
 * @returns The request.
 */
function request(body: TmJsonObject = {}, tree: TmSearchRequest['tree'] = null): TmSearchRequest {
  return {
    tree,
    route: tree === 'browse' ? 'centers/get-by-parent-ids' : 'centers/query',
    body: { select: 'Id,Code,Name', orderBy: 'Code', skip: 0, take: 50, includeCount: true, ...body },
    filters: [],
    namedFilters: [],
  };
}

/**
 * The result of a read under a request.
 *
 * @param under - The request.
 * @param set - The rows.
 * @returns The result.
 */
function result(under: TmSearchRequest, set: TmQueryRowSet = read('Id', 'Code', 'Name')): TmSearchResult {
  return { ok: true, key: { canonical: CANONICAL, cols: 'null', request: under, generation: 0, slot: 1, source: 'load' }, set, ancestors: null, total: 0, capped: false, localized: false };
}

/**
 * A row of an id.
 *
 * @param id - The id.
 * @returns The row.
 */
function row(id: TmId): TmPlanRow {
  return { id } as unknown as TmPlanRow;
}

/**
 * A page to remember: two centers on screen in the request's form, unless overridden.
 *
 * @param over - The members that differ.
 * @returns The page.
 */
function page(over: Partial<ɵTmSearchPage> = {}): ɵTmSearchPage {
  const under = over.request ?? request();
  const held = over.result ?? result(under);
  const shown: TmSearchShown = { form: under.tree, rows: [row(1), row(2)], matches: [], context: new Set(), set: held.set };
  return {
    entity: 'test.Center',
    query: { q: 'jed' },
    canonical: CANONICAL,
    key: held.key,
    result: held,
    request: under,
    shown,
    tree: null,
    visibleIds: [1, 2],
    selection: [],
    highlight: null,
    scroll: undefined,
    ...over,
  };
}

/**
 * A tree's model, as far as the snapshot reads it.
 *
 * @param expanded - The expanded ids.
 * @returns The model.
 */
function treeOf(expanded: readonly TmId[]): ɵTmSearchTreeModel {
  return { merged: (held: TmSearchResult) => held.set, expanded: () => new Set(expanded) } as unknown as ɵTmSearchTreeModel;
}

describe('tmSearchCovers', () => {
  it('holds when the rows carry every term of the select, in any case', () => {
    expect(tmSearchCovers(read('Id', 'Code', 'Name'), 'id,Code')).toBe(true);
    expect(tmSearchCovers(read('Id', "coalesce(Name2, 'a,b')"), "Id,COALESCE(name2, 'a,b')")).toBe(true);
  });

  it('fails for a term the rows lack', () => {
    expect(tmSearchCovers(read('Id', 'Code'), 'Id,Code,CreditLimit')).toBe(false);
  });
});

describe('ɵtmSearchRemembered', () => {
  /**
   * The query a page returns to, with its request.
   *
   * @param query - The query.
   * @param under - The request.
   * @returns What the page asks of its snapshot.
   */
  function now(query: TmSearchQuery, under: TmSearchRequest = request()): Parameters<typeof ɵtmSearchRemembered>[1] {
    return { canonical: CANONICAL, query, list: null, request: under, slot: 1 };
  }

  it('restores the rows for a column removed, which the rows still cover', () => {
    const snapshot = ɵtmSearchSnapshot(page({ query: { q: 'jed', cols: ['Code', 'Name'] } }));
    expect(ɵtmSearchRemembered(snapshot, now({ q: 'jed', cols: ['Code'] }, request({ select: 'Id,Code' })))?.reordered).toBe(false);
  });

  it('restores nothing for an added column the rows do not carry', () => {
    const snapshot = ɵtmSearchSnapshot(page());
    expect(ɵtmSearchRemembered(snapshot, now({ q: 'jed', cols: ['Code', 'Name', 'Manager'] }, request({ select: 'Id,Code,Name,Manager' })))).toBeNull();
  });

  it('restores nothing for another order or another page', () => {
    const snapshot = ɵtmSearchSnapshot(page());
    expect(ɵtmSearchRemembered(snapshot, now({ q: 'jed', order: 'Name' }, request({ orderBy: 'Name' })))).toBeNull();
    expect(ɵtmSearchRemembered(snapshot, now({ q: 'jed', page: 2 }, request({ skip: 50 })))).toBeNull();
  });

  it('restores nothing across forms: a list snapshot for a browse tree', () => {
    const snapshot = ɵtmSearchSnapshot(page());
    expect(ɵtmSearchRemembered(snapshot, now({ q: 'jed' }, request({}, 'browse')))).toBeNull();
  });

  it('restores a browse tree read in another order, to be read again', () => {
    const browse = request({ orderBy: 'Name' }, 'browse');
    const snapshot = ɵtmSearchSnapshot(page({ query: {}, request: browse, result: result(browse), tree: treeOf([12]) }));
    expect(ɵtmSearchRemembered(snapshot, now({}, request({ orderBy: 'Name' }, 'browse')))?.reordered).toBe(false);
    expect(ɵtmSearchRemembered(snapshot, now({}, request({ orderBy: 'Name2' }, 'browse')))?.reordered).toBe(true);
  });

  it("keeps a browse tree's order through a rewrite of the snapshot that keeps its rows", () => {
    const browse = request({ orderBy: 'Name' }, 'browse');
    const snapshot = ɵtmSearchSnapshot(page({ query: {}, request: browse, result: result(browse), tree: treeOf([12]) }));
    // A details page stepping to a neighbour rewrites the highlight alone.
    const stepped = { ...snapshot, highlight: 2 };
    expect(ɵtmSearchRemembered(stepped, now({}, request({ orderBy: 'Name2' }, 'browse')))?.reordered).toBe(true);
  });
});

describe('ɵtmSearchSnapshot', () => {
  it("keeps a browse tree's expansion and no request", () => {
    const browse = request({}, 'browse');
    const snapshot = ɵtmSearchSnapshot(page({ query: {}, request: browse, result: result(browse), tree: treeOf([12, 40]) }));
    expect(snapshot.request).toBeNull();
    expect(snapshot.expanded).toEqual([12, 40]);
  });

  it("keeps a search tree's matches as its ids and none of its expansion", () => {
    const search = request({ includeAncestors: true }, 'search');
    const held = result(search);
    const shown: TmSearchShown = { form: 'search', rows: [row(3), row(7), row(8)], matches: [row(7), row(8)], context: new Set([3]), set: held.set };
    const snapshot = ɵtmSearchSnapshot(page({ request: search, result: held, shown, tree: treeOf([3]), visibleIds: [3, 7, 8] }));
    expect(snapshot.ids).toEqual([7, 8]);
    expect(snapshot.expanded).toBeUndefined();
  });

  it('keeps no rows that no longer answer the query', () => {
    const snapshot = ɵtmSearchSnapshot(page({ key: { ...result(request()).key, canonical: '/app/101/centers?q=riy' } }));
    expect(snapshot.result).toBeNull();
    expect(snapshot.ids).toEqual([]);
  });
});

describe('ɵtmSearchRestore', () => {
  it('restores the rows as the result of a read keyed by the page, reports it, and reads again when stale', () => {
    const reported: unknown[] = [];
    const telemetry = { event: (name: string, props: unknown) => reported.push([name, props]) } as unknown as TmTelemetry;
    const snapshot = ɵtmSearchSnapshot(page());
    const restored = ɵtmSearchRestore(snapshot, { canonical: CANONICAL, query: { q: 'jed' }, list: null, request: request(), slot: 2, identity: 'rows', generation: 3, stale: true }, telemetry);
    expect(restored?.stale).toBe(true);
    expect(restored?.result.key).toEqual(expect.objectContaining({ canonical: 'rows', generation: 3, slot: 2, source: 'restore' }));
    expect(reported).toEqual([['tm.search.restored', { stale: true, rows: 0 }]]);
  });

  it('restores rows that answer one language under that language alone, and keeps knowing they do', () => {
    const telemetry = { event: () => undefined } as unknown as TmTelemetry;
    const read = result(request());
    const localized = ɵtmSearchSnapshot(page({ result: { ...read, localized: true }, key: read.key }));
    const now = { canonical: CANONICAL, query: { q: 'jed' }, list: null, request: request(), identity: 'rows', generation: 0, stale: false };
    expect(ɵtmSearchRestore(localized, { ...now, slot: 1 }, telemetry)?.result.localized).toBe(true);
    expect(ɵtmSearchRestore(localized, { ...now, slot: 2 }, telemetry)).toBeNull();
    expect(ɵtmSearchRestore(ɵtmSearchSnapshot(page()), { ...now, slot: 2 }, telemetry)?.result.localized).toBe(false);
  });

  it('restores nothing, and reports nothing, for rows that do not answer', () => {
    const reported: unknown[] = [];
    const telemetry = { event: (name: string, props: unknown) => reported.push([name, props]) } as unknown as TmTelemetry;
    const snapshot = ɵtmSearchSnapshot(page());
    const now = { canonical: CANONICAL, query: { q: 'jed', order: 'Name' }, list: null, request: request({ orderBy: 'Name' }), slot: 1, identity: 'rows', generation: 0, stale: false };
    expect(ɵtmSearchRestore(snapshot, now, telemetry)).toBeNull();
    expect(reported).toEqual([]);
  });
});
