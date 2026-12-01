// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { Location } from '@angular/common';
import type { SpyLocation } from '@angular/common/testing';
import { computed, signal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, TmPreferences, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmPageState, tmPageStateKey } from '@tellma/core/memory';
import { TmPageContextHarness, TmSearchPageHarness, type TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { tmSearchViewKey } from './tm-search-preferences';
import { ɵTM_SEARCH_STRINGS_EN } from './tm-search-strings';

// The search host over the entity rig's centers, a tree entity routed at
// /17/centers and read through the fake API: the browse tree's first read
// of the roots and the remembered expansion, the children of the rows
// expanded at once in one read, the expansion remembered for a later
// visit, the page state that returns the page with no request, re-reads it
// when a write made it stale and is forgotten when that read is refused,
// the list a tree too large to load shows instead, a search tree with its
// context rows, and the row opened from the page highlighted on Back.

/** One center as the fake server holds it, by select term. */
type TmCenterRow = Readonly<Record<string, TmJson>>;

/**
 * A center: its code and names, its parent, and its subtree's counts.
 *
 * @param id - Its id.
 * @param parent - Its parent's id; `null` for a root.
 * @param name - Its name.
 * @param subtree - How many centers its subtree counts, itself included; a leaf's 1 when omitted.
 * @returns The row.
 */
function center(id: number, parent: number | null, name: string, subtree = 1): TmCenterRow {
  return {
    Id: id,
    ParentId: parent,
    Code: `CC-${id}`,
    Name: name,
    Name2: name,
    SubtreeCount: subtree,
    ActiveSubtreeCount: subtree,
    IsActive: true,
  };
}

// The centers: West (1) with Jeddah (10) and Riyadh (11), East (2) with Dammam (20).
const CENTERS: readonly TmCenterRow[] = [
  center(1, null, 'West', 3),
  center(2, null, 'East', 2),
  center(10, 1, 'Jeddah'),
  center(11, 1, 'Riyadh'),
  center(20, 2, 'Dammam'),
];

/**
 * A row set of centers: each row's terms in the select's order.
 *
 * @param select - The select, its terms comma-separated.
 * @param rows - The centers.
 * @returns The set.
 */
function setOf(select: string, rows: readonly TmCenterRow[]): TmQueryRowSet {
  const terms = select.split(',');
  return {
    columns: terms.map((term) => ({ name: term, type: 'String', nullable: true, groupingKey: false, path: term.split('.') })),
    rows: rows.map((row) => terms.map((term) => row[term] ?? null)),
  };
}

/**
 * The answer of a read by parent: the roots when the body asks for them,
 * then the children of the parents it names, in the server's order.
 *
 * @param all - The centers.
 * @returns The responder.
 */
function byParents(all: readonly TmCenterRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const parents = new Set((body['parentIds'] as readonly TmJson[] | undefined) ?? []);
    const roots = body['includeRoots'] === true ? all.filter((row) => row['ParentId'] === null) : [];
    const children = all.filter((row) => row['ParentId'] !== null && parents.has(row['ParentId']!));
    return { rows: setOf(String(body['select']), [...roots, ...children]) } as unknown as TmJsonObject;
  };
}

/**
 * The answer of a query: the centers whose name holds the search text,
 * counted, with their ancestors when the body asks for them.
 *
 * @param all - The centers.
 * @returns The responder.
 */
function searched(all: readonly TmCenterRow[]): (call: TmFakeApiCall) => TmJsonObject {
  return (call) => {
    const body = call.body as TmJsonObject;
    const text = String(body['search'] ?? '').toLowerCase();
    const matches = all.filter((row) => String(row['Name']).toLowerCase().includes(text));
    // Each match's parents up to its root, once each, the matches themselves left out.
    const byId = new Map(all.map((row) => [row['Id'], row]));
    const ancestors = new Map<TmJson, TmCenterRow>();
    for (const match of matches) {
      for (let parent = byId.get(match['ParentId']!); parent !== undefined; parent = byId.get(parent['ParentId']!)) {
        ancestors.set(parent['Id']!, parent);
      }
    }
    const select = String(body['select']);
    return {
      rows: setOf(select, matches),
      count: matches.length,
      ...(body['includeAncestors'] === true && { ancestors: setOf(select, [...ancestors.values()]) }),
    } as unknown as TmJsonObject;
  };
}

/** What a spec opens the page with. */
interface TmTreeOpenOptions {
  /** The server's answer to a read by parent; the centers' when omitted. */
  readonly parents?: (call: TmFakeApiCall) => unknown;
  /** What the spec waits for once the page opens: the tree grid's rows, or the list's; the tree's when omitted. */
  readonly shows?: 'tree' | 'list';
}

/** What a spec drives. */
interface TmTreeOpened {
  /** The rig. */
  readonly rig: TmEntityRig;
  /** The fake API. */
  readonly api: TmFakeApi;
  /** The page's harness. */
  readonly page: TmSearchPageHarness;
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
 * Whether the page is settled: rendered, and no read runs.
 *
 * @returns Whether it is.
 */
function settled(): boolean {
  const region = host()?.querySelector('.tm-search-host__region');
  return region !== null && region !== undefined && region.getAttribute('aria-busy') !== 'true';
}

/**
 * How many rows the tree grid shows: its row count less the header row.
 *
 * @returns The count, or `-1` while no tree grid shows.
 */
function treeRows(): number {
  const grid = host()?.querySelector('tm-tree-grid [aria-rowcount]');
  return grid === null || grid === undefined ? -1 : Number(grid.getAttribute('aria-rowcount')) - 1;
}

/**
 * Waits until the page is settled with the tree grid showing a number of rows.
 *
 * @param count - The rows.
 * @param description - What the spec waits for.
 */
async function treeShows(count: number, description: string): Promise<void> {
  await tmSettleUntil(() => settled() && treeRows() === count, description);
}

/**
 * The reads by parent the fake API received.
 *
 * @param api - The fake API.
 * @returns Their bodies, oldest first.
 */
function parentReads(api: TmFakeApi): TmJsonObject[] {
  return api
    .calls()
    .filter((call) => call.route === 'centers/get-by-parent-ids')
    .map((call) => call.body as TmJsonObject);
}

/**
 * The queries the fake API received.
 *
 * @param api - The fake API.
 * @returns Their bodies, oldest first.
 */
function queries(api: TmFakeApi): TmJsonObject[] {
  return api
    .calls()
    .filter((call) => call.route === 'centers/query')
    .map((call) => call.body as TmJsonObject);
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

/** The page-state key of the centers' search page. */
const CENTERS_PAGE = tmPageStateKey('/17/centers');

/**
 * Opens the centers' search page, wide at `xl` where the tree grid shows,
 * and waits for it to settle on its rows.
 *
 * @param url - The URL.
 * @param options - The answer to a read by parent, and what to wait for.
 * @returns What the spec drives.
 */
async function openCenters(url = '/17/centers', options: TmTreeOpenOptions = {}): Promise<TmTreeOpened> {
  const width = signal<TmBreakpoint>('xl');
  const order: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];
  const breakpoints: Partial<TmBreakpoints> = {
    current: width.asReadonly(),
    atLeast: (at) => computed(() => order.indexOf(width()) >= order.indexOf(at)),
  };
  const rig = await tmEntityRig({ access: { isSystem: true }, providers: [{ provide: TmBreakpoints, useValue: breakpoints }] });
  rig.api.respond('centers/get-by-parent-ids', options.parents ?? byParents(CENTERS));
  rig.api.respond('centers/query', searched(CENTERS));
  await rig.router.navigateByUrl(url);
  if (options.shows === 'list') {
    await tmSettleUntil(() => settled() && host()?.querySelector('tm-grid [role="row"][aria-rowindex="2"]') != null, 'the list shows');
  } else {
    await tmSettleUntil(() => settled() && treeRows() > 0, 'the tree shows');
  }
  const page = await TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
  return { rig, api: rig.api, page };
}

/**
 * Leaves the search page for a center's details page, which remembers the
 * page's state as it goes.
 *
 * @param rig - The rig.
 */
async function leave(rig: TmEntityRig): Promise<void> {
  await rig.router.navigateByUrl('/17/centers/1');
  await tmSettleUntil(() => host() === null, 'the search page leaves');
}

describe('tm-search-host, a tree entity', () => {
  describe('the browse tree', () => {
    it('opens as a tree in one read of the roots and the remembered expansion', async () => {
      const { api, page } = await openCenters();
      expect(parentReads(api)).toEqual([expect.objectContaining({ parentIds: [], includeRoots: true })]);
      expect(queries(api)).toHaveLength(0);
      expect(await page.getTreeGrid()).not.toBeNull();
      expect(await page.getGrid()).toBeNull();
      expect(await page.getList()).toBe('Tree');
      expect(treeRows()).toBe(2);
    });

    it('loads the children of the rows expanded at once in one read, without the roots', async () => {
      const { api } = await openCenters();
      const expanders = [...host()!.querySelectorAll<HTMLButtonElement>('tm-tree-grid [data-tm-expander]')];
      expect(expanders).toHaveLength(2);
      // Both expands in one task, so the tree grid hands their rows over in one batch.
      for (const expander of expanders) {
        expander.click();
      }
      await treeShows(5, 'both roots show their children');
      expect(parentReads(api)).toHaveLength(2);
      expect(parentReads(api)[1]).toEqual(expect.objectContaining({ parentIds: [1, 2], includeRoots: false }));
    });

    it('opens a later visit with the rows expanded before, their children in the first read', async () => {
      const { api, page, rig } = await openCenters();
      await (await page.getTreeGrid())!.expand(0);
      await treeShows(4, 'West shows its children');
      await leave(rig);
      // No page state, so the visit is a first load, which reads the remembered expansion's children.
      TestBed.inject(TmPageState).forget(CENTERS_PAGE);
      await rig.router.navigateByUrl('/17/centers');
      await treeShows(4, 'the later visit shows West expanded');
      expect(parentReads(api)).toHaveLength(3);
      expect(parentReads(api)[2]).toEqual(expect.objectContaining({ parentIds: [1], includeRoots: true }));
      expect(await (await page.getTreeGrid())!.isExpanded(0)).toBe(true);
    });

    it('collapses a row out of the remembered expansion, so a later visit reads only the roots', async () => {
      const { api, page, rig } = await openCenters();
      const tree = (await page.getTreeGrid())!;
      await tree.expand(0);
      await treeShows(4, 'West shows its children');
      await tree.collapse(0);
      await treeShows(2, 'West collapses');
      await leave(rig);
      TestBed.inject(TmPageState).forget(CENTERS_PAGE);
      await rig.router.navigateByUrl('/17/centers');
      await treeShows(2, 'the later visit shows the roots');
      expect(parentReads(api).at(-1)).toEqual(expect.objectContaining({ parentIds: [], includeRoots: true }));
    });

    it('shows a tree too large to load at once as a list, says so, and writes no preference', async () => {
      const { api, page, rig } = await openCenters('/17/centers', {
        parents: () => {
          throw new TmApiError({ kind: 'limit', status: 413, code: 'limit' });
        },
        shows: 'list',
      });
      expect(await page.getTreeNotice()).toBe(ɵTM_SEARCH_STRINGS_EN.treeTooLarge);
      expect(await page.getTreeGrid()).toBeNull();
      expect(await page.getGrid()).not.toBeNull();
      expect(await page.getStateHeading()).toBeNull();
      expect(parentReads(api)).toHaveLength(1);
      expect(queries(api)).toHaveLength(1);
      expect(events(rig, 'tm.search.tree-fallback')).toHaveLength(1);
      const entity = rig.entities.get('gl.Center').name;
      expect(TestBed.inject(TmPreferences).get(tmSearchViewKey(entity))()).toEqual({});
    });
  });

  describe('the page state', () => {
    it('returns the page it left, expansion and all, with no request', async () => {
      const { api, page, rig } = await openCenters();
      await (await page.getTreeGrid())!.expand(0);
      await treeShows(4, 'West shows its children');
      await leave(rig);
      await rig.router.navigateByUrl('/17/centers');
      await treeShows(4, 'the page returns as it was left');
      expect(parentReads(api)).toHaveLength(2);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: false, rows: 4 });
    });

    it('shows the page it left and reads it again when a write made it stale', async () => {
      const { api, rig } = await openCenters();
      await leave(rig);
      TestBed.inject(TmPageState).markStale({ tenantId: 17, entity: 'gl.Center' });
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => settled() && parentReads(api).length === 2, 'the stale page reads again');
      expect(treeRows()).toBe(2);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: true, rows: 2 });
      expect(TestBed.inject(TmPageState).isStale(CENTERS_PAGE)).toBe(false);
    });

    it('forgets the page when the server refuses that read', async () => {
      const { api, rig } = await openCenters();
      await leave(rig);
      const pageState = TestBed.inject(TmPageState);
      pageState.markStale({ tenantId: 17, entity: 'gl.Center' });
      api.respond('centers/get-by-parent-ids', () => {
        throw new TmApiError({ kind: 'forbidden', status: 403, code: 'forbidden' });
      });
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => settled() && parentReads(api).length === 2, 'the refused read lands');
      expect(pageState.recall(CENTERS_PAGE)).toBeUndefined();
    });

    it('highlights the row it opened when Back returns to it', async () => {
      const { api, page, rig } = await openCenters();
      const location = TestBed.inject(Location) as SpyLocation;
      await TestBed.inject(TmPageContextHarness).invoke('search.open', { id: 2 });
      await tmSettleUntil(() => location.path() === '/17/centers/2', 'East opens');
      // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
      TestBed.inject(Router).setUpLocationChangeListener();
      location.back();
      await treeShows(2, 'Back returns to the tree');
      expect(parentReads(api)).toHaveLength(1);
      // East is the second row.
      expect((await (await page.getTreeGrid())!.getActiveCell())?.row).toBe(1);
    });
  });

  describe('the search tree', () => {
    it('shows the matches inside their ancestors, which are muted and named as such', async () => {
      const { api, page } = await openCenters('/17/centers?q=jed');
      expect(queries(api)).toEqual([expect.objectContaining({ search: 'jed', includeAncestors: true })]);
      expect(parentReads(api)).toHaveLength(0);
      // West, an ancestor that did not match, then Jeddah under it.
      expect(treeRows()).toBe(2);
      expect(await page.getContextRowIndexes()).toEqual([0]);
      expect(await page.getLegend()).toBe(ɵTM_SEARCH_STRINGS_EN.contextLegend);
      const context = host()!.querySelector('tm-tree-grid [role="row"].tm-grid__row--muted');
      expect(context?.textContent).toContain(ɵTM_SEARCH_STRINGS_EN.ancestorOfMatch);
    });
  });
});
