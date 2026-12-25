// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Location } from '@angular/common';
import type { SpyLocation } from '@angular/common/testing';
import { computed, signal } from '@angular/core';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TmApiError, TmPreferences, type TmJson, type TmJsonObject, type TmQueryRowSet } from '@tellma/core';
import { TmPageState, tmPageStateKey, TmTreeExpansion } from '@tellma/core/memory';
import { TmPageContextHarness, TmSearchPageHarness, type TmFakeApi, type TmFakeApiCall } from '@tellma/core-testing';
import { TmBreakpoints, type TmBreakpoint } from '@tellma/core-ui';
import { TmConfirmHarness } from '@tellma/core-ui-testing';

import { tmEntityRig, type TmEntityRig } from '../../src/entity/tm-entity.testing.util';
import { tmSettle, tmSettleUntil } from '../../src/routes/tm-app.testing.util';
import { ɵtmSearchChunks } from './tm-search-host';
import { tmSearchViewKey } from './tm-search-preferences';
import { ɵTM_SEARCH_TREE_STRINGS_EN } from './tm-search-tree-strings';
import { tmSearchTestReturnLoads } from './tm-search.testing.util';

// The search host over the entity rig's centers, a tree entity routed at
// /17/centers and read through the fake API: the browse tree's first read
// of the roots and the remembered expansion, the children of the rows
// expanded at once in one read, the expansion remembered for a later
// visit, the page state that returns the page with no request, re-reads it
// when a write made it stale and is forgotten when that read is refused,
// the header over skeleton rows while a tree's first load brings its code,
// the list a tree too large to load shows instead, an expand whose read
// fails, a tree's code that does not load, an active-only browse tree's
// inactive rows kept for the active rows under them, a search tree with its
// context rows, the row opened from the page
// highlighted on Back, the tree of tiles a narrow page shows, and Delete with
// descendants over the selection.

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
    Name1: name,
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
    const matches = all.filter((row) => String(row['Name1']).toLowerCase().includes(text));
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
  /** What the spec waits for once the page opens: the tree grid's rows, the list's or the tree of tiles'; the tree grid's when omitted. */
  readonly shows?: 'tree' | 'list' | 'tiles';
  /** The width the page opens at; `xl`, where the tree grid shows, when omitted. */
  readonly width?: TmBreakpoint;
  /** Whether the user may read only some centers; every one when omitted. */
  readonly restricted?: boolean;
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
 * The tree of tiles' rendered tiles.
 *
 * @returns Their elements, in order.
 */
function tiles(): HTMLElement[] {
  return [...(host()?.querySelectorAll<HTMLElement>('tm-search-tree-tiles .tm-tiles__item[data-index]') ?? [])];
}

/**
 * The entity rig over the centers, at a width, its reads answered.
 *
 * @param options - The answer to a read by parent, and the width.
 * @returns The rig.
 */
async function centersRig(options: TmTreeOpenOptions = {}): Promise<TmEntityRig> {
  const width = signal<TmBreakpoint>(options.width ?? 'xl');
  const order: readonly TmBreakpoint[] = ['xs', 'sm', 'md', 'lg', 'xl', 'xxl'];
  const breakpoints: Partial<TmBreakpoints> = {
    current: width.asReadonly(),
    atLeast: (at) => computed(() => order.indexOf(width()) >= order.indexOf(at)),
  };
  const access = options.restricted === true ? { securables: [{ resource: 'test.Center', action: 'Read', hasFilter: true, hasDirectGrant: true }] } : { isSystem: true };
  const rig = await tmEntityRig({ access, providers: [{ provide: TmBreakpoints, useValue: breakpoints }] });
  rig.api.respond('centers/get-by-parent-ids', options.parents ?? byParents(CENTERS));
  rig.api.respond('centers/query', searched(CENTERS));
  return rig;
}

/**
 * Opens the centers' search page, wide at `xl` where the tree grid shows
 * unless a width is named, and waits for it to settle on its rows.
 *
 * @param url - The URL.
 * @param options - The answer to a read by parent, what to wait for and the width.
 * @returns What the spec drives.
 */
async function openCenters(url = '/17/centers', options: TmTreeOpenOptions = {}): Promise<TmTreeOpened> {
  const rig = await centersRig(options);
  await rig.router.navigateByUrl(url);
  if (options.shows === 'list') {
    await tmSettleUntil(() => settled() && host()?.querySelector('tm-grid [role="row"][aria-rowindex="2"]') != null, 'the list shows');
  } else if (options.shows === 'tiles') {
    await tmSettleUntil(() => settled() && tiles().length > 0, 'the tree of tiles shows');
  } else {
    await tmSettleUntil(() => settled() && treeRows() > 0, 'the tree shows');
  }
  return { rig, api: rig.api, page: await pageOf(rig) };
}

/**
 * The search page's harness, over the page on screen now: a page the router
 * made again, after leaving and coming back, needs a harness of its own.
 *
 * @param rig - The rig.
 * @returns The harness.
 */
function pageOf(rig: TmEntityRig): Promise<TmSearchPageHarness> {
  return TestbedHarnessEnvironment.loader(rig.router.fixture).getHarness(TmSearchPageHarness);
}

/**
 * Leaves the search page for a center's details page, which remembers the
 * page's state as it goes, once the code it remembers itself with loads.
 *
 * @param rig - The rig.
 */
async function leave(rig: TmEntityRig): Promise<void> {
  await tmSearchTestReturnLoads();
  await rig.router.navigateByUrl('/17/centers/1');
  await tmSettleUntil(() => host() === null, 'the search page leaves');
}

describe('tm-search-host, a tree entity', () => {
  // The route's code and the chunks a first read loads (its return, a tree's model and grid, and the selection bar,
  // which a settled page waits for) load once up front: each file's first test waits on its page with a 4 s deadline,
  // which a cold fetch of that code from the test server must not spend.
  beforeAll(async () => {
    await Promise.all([
      import('@tellma/core/search' as string),
      import('./tm-search-return'),
      import('./tm-search-tree-model'),
      import('./tm-search-tree-grid'),
      import('./tm-search-bulk-bar'),
    ]);
  });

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

    it('keeps a header over skeleton rows through a first load, while the tree loads its code, until the rows arrive', async () => {
      // The read is held, so the tree's chunks land while the rows wait.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const centers = byParents(CENTERS);
      const rig = await centersRig({
        parents: async (call) => {
          await held;
          return centers(call);
        },
      });
      const header = (): boolean => host()?.querySelector('[role="columnheader"]') != null;
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(header, 'the first frame draws the header');
      await import('./tm-search-tree-model');
      await import('./tm-search-tree-grid');
      for (let step = 0; step < 5; step++) {
        await tmSettle();
        expect(header()).toBe(true);
      }
      release();
      await treeShows(2, 'the roots arrive');
      expect(header()).toBe(true);
      expect(parentReads(rig.api)).toHaveLength(1);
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
      // The expander, since a press on a row's cell opens the row.
      await (await page.getTreeGrid())!.clickExpander(0);
      await treeShows(4, 'West shows its children');
      await leave(rig);
      // No page state, so the visit is a first load, which reads the remembered expansion's children.
      TestBed.inject(TmPageState).forget(CENTERS_PAGE);
      await rig.router.navigateByUrl('/17/centers');
      await treeShows(4, 'the later visit shows West expanded');
      expect(parentReads(api)).toHaveLength(3);
      expect(parentReads(api)[2]).toEqual(expect.objectContaining({ parentIds: [1], includeRoots: true }));
      expect(await (await (await pageOf(rig)).getTreeGrid())!.isExpanded(0)).toBe(true);
    });

    it('collapses a row out of the remembered expansion, so a later visit reads only the roots', async () => {
      const { api, page, rig } = await openCenters();
      const tree = (await page.getTreeGrid())!;
      // The expander both ways, since a press on a row's cell opens the row.
      await tree.clickExpander(0);
      await treeShows(4, 'West shows its children');
      await tree.clickExpander(0);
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
      expect(await page.getTreeNotice()).toBe(ɵTM_SEARCH_TREE_STRINGS_EN.treeTooLarge);
      expect(await page.getTreeGrid()).toBeNull();
      expect(await page.getGrid()).not.toBeNull();
      expect(await page.getStateHeading()).toBeNull();
      expect(parentReads(api)).toHaveLength(1);
      expect(queries(api)).toHaveLength(1);
      expect(events(rig, 'tm.search.tree-fallback')).toHaveLength(1);
      const entity = rig.entities.get('test.Center').name;
      expect(TestBed.inject(TmPreferences).get(tmSearchViewKey(entity))()).toEqual({});
    });

    it('collapses a row whose children fail to load, and leaves it out of the remembered expansion', async () => {
      const centers = byParents(CENTERS);
      const { api, page } = await openCenters('/17/centers', {
        parents: (call) => {
          if ((call.body as TmJsonObject)['includeRoots'] === false) {
            throw new TmApiError({ kind: 'server', status: 500, code: 'server' });
          }
          return centers(call);
        },
      });
      const tree = (await page.getTreeGrid())!;
      // The expander, since a press on a row's cell opens the row.
      await tree.clickExpander(0);
      await tmSettleUntil(() => settled() && parentReads(api).length === 2, "West's children fail to load");
      await treeShows(2, 'West collapses again');
      expect(await tree.isExpanded(0)).toBe(false);
      expect([...TestBed.inject(TmTreeExpansion).expanded(CENTERS_PAGE)()]).not.toContain(1);
    });
  });

  describe('a tree with no visible roots', () => {
    /** The answer of a read by parent for a user whose rows are all under roots hidden from them. */
    const hidden = byParents(CENTERS.filter((row) => row['ParentId'] !== null));

    /**
     * Opens the centers' search page on a tree with no rows.
     *
     * @param options - The width, whether the user's read is restricted, and the URL's query.
     * @returns What the spec drives.
     */
    async function openEmpty(options: TmTreeOpenOptions & { readonly query?: string }): Promise<TmTreeOpened> {
      const rig = await centersRig({ parents: hidden, ...options });
      await rig.router.navigateByUrl(`/17/centers${options.query ?? ''}`);
      await tmSettleUntil(() => settled() && host()?.querySelector('tm-search-state') != null, 'the state shows');
      return { rig, api: rig.api, page: await pageOf(rig) };
    }

    it.each([
      ['the tree grid', 'xl', ''],
      ['the tree of tiles', 'xs', ''],
      ['a tree with its inactive rows', 'xl', '?inactive=1'],
    ] as const)('says so in %s to a user who may read only some rows, and Switch to List shows those', async (_, width, query) => {
      const announce = vi.spyOn(LiveAnnouncer.prototype, 'announce').mockResolvedValue(undefined);
      onTestFinished(() => announce.mockRestore());
      const { api, page } = await openEmpty({ restricted: true, width, query });
      expect(await page.getStateHeading()).toBe('No items are visible in this tree.');
      expect(host()!.querySelector('tm-search-state')!.textContent).toContain('Try switching to List view to see the records available to you.');
      expect(await page.getStateActions()).toEqual(['Switch to List']);
      const said = 'No items are visible in this tree. Try switching to List view to see the records available to you.';
      await tmSettleUntil(() => announce.mock.calls.some(([text]) => text === said), 'the state is announced');
      // The cached grants decide: of the centers, the page asked the server only for the tree it shows.
      const centers = api.calls().filter((call) => call.route.startsWith('centers/'));
      expect(centers.map((call) => call.route)).toEqual(['centers/get-by-parent-ids']);

      await page.clickStateAction('Switch to List');
      await tmSettleUntil(() => settled() && queries(api).length === 1 && host()!.querySelector('tm-search-state') === null, 'the list shows');
      expect(await page.getList()).toBe('List');
      expect(host()!.textContent).toContain('CC-10');
    });

    it('invites a user who may read every row to add the first one instead', async () => {
      const { page } = await openEmpty({});
      expect(await page.getStateHeading()).toBe('Nothing here yet');
      expect(await page.getStateActions()).not.toContain('Switch to List');
    });

    it('says a search matches nothing as any search does', async () => {
      const { page } = await openEmpty({ restricted: true, query: '?q=zzz' });
      expect(await page.getStateHeading()).toBe('No matches');
      expect(await page.getStateActions()).toEqual(['Clear search']);
    });
  });

  describe("the tree's code", () => {
    /**
     * Fails the tree's chunks' next loads, with nothing of them loaded in
     * this tab, until the test ends.
     *
     * @param errors - What each next load rejects with; a later load loads.
     */
    function failTreeLoads(...errors: Error[]): void {
      const { model, grid, tree } = ɵtmSearchChunks;
      ɵtmSearchChunks.model = null;
      ɵtmSearchChunks.grid = null;
      ɵtmSearchChunks.tree = () => {
        const error = errors.shift();
        return error === undefined ? tree() : Promise.reject(error);
      };
      onTestFinished(() => {
        Object.assign(ɵtmSearchChunks, { model, grid, tree });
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

    it("shows the chunk's error view in the rows' place, reported, when a module of the tree does not load", async () => {
      failTreeLoads(new TypeError('Failed to fetch dynamically imported module: /chunk-tree-model.js'));
      const rig = await centersRig();
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => host()?.querySelector('.tm-search-host__region tm-route-error') != null, 'the error view shows');
      expect(treeRows()).toBe(-1);
      expect(reported(rig)).toBeGreaterThanOrEqual(1);
    });

    it("reads again in place on the view's Try again after a failure that was no module's, and shows the tree", async () => {
      failTreeLoads(new Error('The tree could not be made.'));
      const rig = await centersRig();
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => host()?.querySelector('.tm-search-host__region tm-route-error') != null, 'the error view shows');
      expect(reported(rig)).toBeGreaterThanOrEqual(1);

      host()!.querySelector<HTMLButtonElement>('.tm-search-host__region tm-route-error button')!.click();
      await tmSettleUntil(() => settled() && treeRows() > 0, 'the tree shows');
      expect(host()!.querySelector('.tm-search-host__region tm-route-error')).toBeNull();
      expect(treeRows()).toBe(2);
    });
  });

  describe('the page state', () => {
    it('returns the page it left, expansion and all, with no request', async () => {
      const { api, page, rig } = await openCenters();
      // The expander, since a press on a row's cell opens the row.
      await (await page.getTreeGrid())!.clickExpander(0);
      await treeShows(4, 'West shows its children');
      await leave(rig);
      await rig.router.navigateByUrl('/17/centers');
      await treeShows(4, 'the page returns as it was left');
      expect(parentReads(api)).toHaveLength(2);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: false, rows: 4 });
    });

    it('shows the page it left while it reads it again, when a write made it stale', async () => {
      const { api, rig } = await openCenters();
      await leave(rig);
      TestBed.inject(TmPageState).markStale({ tenantId: 17, entity: 'test.Center' });
      // The re-read is held, so the remembered rows must show while it runs.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      const centers = byParents(CENTERS);
      api.respond('centers/get-by-parent-ids', async (call: TmFakeApiCall) => {
        await held;
        return centers(call);
      });
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => parentReads(api).length === 2 && treeRows() === 2, 'the remembered rows show while the read runs');
      release();
      await tmSettleUntil(settled, 'the stale page reads again');
      expect(treeRows()).toBe(2);
      expect(events(rig, 'tm.search.restored').at(-1)).toEqual({ stale: true, rows: 2 });
      expect(TestBed.inject(TmPageState).isStale(CENTERS_PAGE)).toBe(false);
    });

    it('forgets the page when the server refuses that read', async () => {
      const { api, rig } = await openCenters();
      await leave(rig);
      const pageState = TestBed.inject(TmPageState);
      pageState.markStale({ tenantId: 17, entity: 'test.Center' });
      api.respond('centers/get-by-parent-ids', () => {
        throw new TmApiError({ kind: 'forbidden', status: 403, code: 'forbidden' });
      });
      await rig.router.navigateByUrl('/17/centers');
      await tmSettleUntil(() => settled() && parentReads(api).length === 2, 'the refused read lands');
      expect(pageState.recall(CENTERS_PAGE)).toBeUndefined();
    });

    it('highlights the row it opened when Back returns to it', async () => {
      const { api, rig } = await openCenters();
      await tmSearchTestReturnLoads();
      const location = TestBed.inject(Location) as SpyLocation;
      await TestBed.inject(TmPageContextHarness).invoke('search.open', { id: 2 });
      await tmSettleUntil(() => location.path() === '/17/centers/2', 'East opens');
      // The app's bootstrap listens for Back and Forward; the test bed's router starts without it.
      TestBed.inject(Router).setUpLocationChangeListener();
      location.back();
      await treeShows(2, 'Back returns to the tree');
      expect(parentReads(api)).toHaveLength(1);
      // East is the second row, in the page Back made.
      expect((await (await (await pageOf(rig)).getTreeGrid())!.getActiveCell())?.row).toBe(1);
    });
  });

  describe("an active-only browse tree's inactive rows", () => {
    // West (1) inactive, kept by the server for its active children; its active subtree counts them alone.
    const INACTIVE_WEST: readonly TmCenterRow[] = [{ ...CENTERS[0]!, IsActive: false, ActiveSubtreeCount: 2 }, ...CENTERS.slice(1)];

    it('shows an inactive row kept for the active rows under it muted, named as inactive, with its children on expand', async () => {
      const { api, page } = await openCenters('/17/centers', { parents: byParents(INACTIVE_WEST) });
      expect(parentReads(api)[0]).toEqual(expect.objectContaining({ includeInactive: false, select: expect.stringContaining('IsActive') }));
      expect(await page.getContextRowIndexes()).toEqual([0]);
      expect(await page.getLegend()).toBe(ɵTM_SEARCH_TREE_STRINGS_EN.inactiveLegend);
      const context = host()!.querySelector('tm-tree-grid [role="row"].tm-grid__row--muted');
      expect(context?.textContent).toContain(ɵTM_SEARCH_TREE_STRINGS_EN.inactive);
      expect(context?.textContent).not.toContain(ɵTM_SEARCH_TREE_STRINGS_EN.ancestorOfMatch);
      // The row still loads the active children it holds; the expander, since a press on a row's cell opens the row.
      await (await page.getTreeGrid())!.clickExpander(0);
      await treeShows(4, 'West shows its children');
      expect(await page.getContextRowIndexes()).toEqual([0]);
    });

    it('marks nothing once inactive rows are asked for', async () => {
      const { api, page } = await openCenters('/17/centers?inactive=1', { parents: byParents(INACTIVE_WEST) });
      expect(parentReads(api)[0]).toEqual(expect.objectContaining({ includeInactive: true }));
      expect(await page.getContextRowIndexes()).toEqual([]);
      expect(await page.getLegend()).toBeNull();
    });

    it('marks the tile of an inactive row kept for the active rows under it muted and says in words what it is', async () => {
      await openCenters('/17/centers', { parents: byParents(INACTIVE_WEST), width: 'xs', shows: 'tiles' });
      expect(tiles().map((tile) => tile.classList.contains('tm-tiles__item--context'))).toEqual([true, false]);
      expect(tiles()[0]!.textContent).toContain(ɵTM_SEARCH_TREE_STRINGS_EN.inactive);
      expect(tiles()[1]!.textContent).not.toContain(ɵTM_SEARCH_TREE_STRINGS_EN.inactive);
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
      expect(await page.getLegend()).toBe(ɵTM_SEARCH_TREE_STRINGS_EN.contextLegend);
      const context = host()!.querySelector('tm-tree-grid [role="row"].tm-grid__row--muted');
      expect(context?.textContent).toContain(ɵTM_SEARCH_TREE_STRINGS_EN.ancestorOfMatch);
    });
  });

  describe('the tree of tiles', () => {
    it('loads the children of the rows expanded at once in one read, without the roots', async () => {
      const { api } = await openCenters('/17/centers', { width: 'xs', shows: 'tiles' });
      expect(tiles()).toHaveLength(2);
      const twisties = tiles().map((tile) => tile.querySelector<HTMLElement>('[data-tm-twisty]')!);
      // Both expands in one task, so the tiles hand their rows over in one batch.
      for (const twisty of twisties) {
        twisty.click();
      }
      await tmSettleUntil(() => settled() && tiles().length === 5, 'both roots show their children');
      expect(parentReads(api)).toHaveLength(2);
      expect(parentReads(api)[1]).toEqual(expect.objectContaining({ parentIds: [1, 2], includeRoots: false }));
    });

    it('folds the Tree/List toggle into More below sm, after Refresh and the views', async () => {
      const { api, page } = await openCenters('/17/centers', { width: 'xs', shows: 'tiles' });
      await tmSettleUntil(() => host()?.querySelector('[data-tm-more]') != null, 'More loads');
      expect(host()!.querySelector('tm-segmented[data-tm-list]')).toBeNull();
      const menu = await page.openMore();
      expect((await menu.getItemLabels()).slice(-5)).toEqual(['Refresh', 'Grid', 'Tiles', 'Tree', 'List']);
      expect(await menu.isChecked('Tree')).toBe(true);
      await menu.clickItem('List');
      await tmSettleUntil(() => settled() && queries(api).length > 0, 'the list reads its first page');
      expect(await page.getList()).toBe('List');
    });

    it("marks a search tree's context tiles muted and says in words what they are", async () => {
      await openCenters('/17/centers?q=jed', { width: 'xs', shows: 'tiles' });
      // West, an ancestor that did not match, then Jeddah under it.
      expect(tiles()).toHaveLength(2);
      expect(tiles().map((tile) => tile.classList.contains('tm-tiles__item--context'))).toEqual([true, false]);
      expect(tiles()[0]!.textContent).toContain(ɵTM_SEARCH_TREE_STRINGS_EN.ancestorOfMatch);
      expect(tiles()[1]!.textContent).not.toContain(ɵTM_SEARCH_TREE_STRINGS_EN.ancestorOfMatch);
    });
  });

  describe('the selection', () => {
    it('deletes the selected rows with their descendants after asking "Delete 1 item and everything under it?"', async () => {
      const { rig, api, page } = await openCenters();
      api.respond('centers/delete-with-descendants', null);
      await tmSettleUntil(() => host()?.querySelector('tm-search-bulk') != null, 'the selection bar loads');
      await TestBed.inject(TmPageContextHarness).invoke('search.select', { ids: [1], mode: 'replace' });
      await tmSettle();

      const menu = await page.openSelectionActions();
      expect(await menu.getItemLabels()).toEqual(expect.arrayContaining(['Delete', 'Delete with descendants']));
      await menu.clickItem('Delete with descendants');
      await tmSettleUntil(() => document.querySelector('tm-modal-shell tm-confirm-content') !== null, 'the question opens');
      const confirm = await TestbedHarnessEnvironment.documentRootLoader(rig.router.fixture).getHarness(TmConfirmHarness);
      expect([await confirm.getTitle(), await confirm.getMessage()]).toEqual(['Delete 1 item and everything under it?', 'This cannot be undone.']);
      await confirm.choose('Delete with descendants');
      await tmSettleUntil(() => api.calls().some((call) => call.route === 'centers/delete-with-descendants'), 'the delete is sent');
      expect(api.calls().filter((call) => call.route === 'centers/delete-with-descendants').map((call) => call.body)).toEqual([{ ids: [1] }]);
    });
  });
});
