// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DestroyRef, effect, inject, untracked, type Injector, type Signal } from '@angular/core';
import { TmLocalization, TmTelemetry, type TmEntityDescriptor, type TmId, type TmJson, type TmQueryRowSet, type TmSearchQuery, type TmSearchSnapshot } from '@tellma/core';
import { TmPageState, type TmPageStateKey } from '@tellma/core/memory';

import type { TmSearchShown } from './tm-search-grid-page';
import type { TmSearchState, TmSearchView } from './tm-search-model';
import { tmSearchRereads, tmSearchTerms, type TmSearchFailure, type TmSearchReadKey, type TmSearchResult } from './tm-search-read';
import type { TmSearchRequest } from './tm-search-request';
import type { ɵTmSearchTiles } from './tm-search-tiles';
import type { ɵTmSearchTreeModel } from './tm-search-tree-model';

// A search page's return (spec 0030 §15): the snapshot the page remembers
// of itself as it is left and before it opens a row, and the rule that
// decides whether a snapshot's rows answer the query the page returns to,
// with the result a return restores; and the page's side of the tab's page
// state, which only this code reads and writes. It loads in a chunk of its
// own beside the page's first read: the tab's page state lives in memory,
// so a snapshot exists only once this code has written one, and a return
// finds it loaded.

/** What a returning page asks of its snapshot: the query it resolved, and the request that query reads with. */
export interface ɵTmSearchNow {
  /** The canonical URL of the resolved query. */
  readonly canonical: string;
  /** The resolved query. */
  readonly query: TmSearchQuery;
  /** A drill-through list's fixed filter; `null` for none. */
  readonly list: string | null;
  /** The request the resolved query reads with. */
  readonly request: TmSearchRequest;
  /** The content slot of the active language. */
  readonly slot: number;
}

/** What a returning page restores its rows under: the query it resolved and its request, the read's key, and the page state's stale mark. */
export interface ɵTmSearchReturning extends ɵTmSearchNow {
  /** The identity of the rows the resolved query reads, which keys the read. */
  readonly identity: string;
  /** The refresh generation the page is at. */
  readonly generation: number;
  /** Whether the page state marked the snapshot stale. */
  readonly stale: boolean;
}

/** A snapshot's rows that answer a returning page's query, and whether they must be read again regardless. */
export interface ɵTmSearchRemembered {
  /** The remembered rows. */
  readonly result: NonNullable<TmSearchSnapshot['result']>;
  /** Whether the rows were read in another order than the request's, as a browse tree's after a language switch. */
  readonly reordered: boolean;
}

/** What the page remembers itself from: its query, its read, its rows, and what the user did with them. */
export interface ɵTmSearchPage {
  /** The entity's name. */
  readonly entity: string;
  /** The query. */
  readonly query: TmSearchQuery;
  /** Its canonical URL. */
  readonly canonical: string;
  /** The read's key; `null` while the query reads nothing. */
  readonly key: TmSearchReadKey | null;
  /** The result on screen; `null` for none. */
  readonly result: TmSearchResult | null;
  /** The request the query reads with; `null` for none. */
  readonly request: TmSearchRequest | null;
  /** The rows on screen and the tree they form. */
  readonly shown: TmSearchShown;
  /** The tree's model, for a tree entity; `null` otherwise. */
  readonly tree: ɵTmSearchTreeModel | null;
  /** The ids of the rows on screen in the order they show. */
  readonly visibleIds: readonly TmId[];
  /** The selected rows' ids. */
  readonly selection: readonly TmId[];
  /** The row last opened, else the highlighted one; `null` for none. */
  readonly highlight: TmId | null;
  /** The tiles' scroll offset while they show; `undefined` for the grid. */
  readonly scroll: number | undefined;
}

/**
 * The order each browse tree's remembered rows were read in. A browse
 * snapshot keeps no request, so its order is kept here, by the snapshot's
 * rows object, which a rewrite of the snapshot that keeps its rows (a
 * details page stepping to a neighbour rewrites its highlight) carries over
 * by reference.
 */
const BROWSE_ORDERS = new WeakMap<object, string>();

/**
 * A request's order, as text that compares.
 *
 * @param request - The request.
 * @returns The order.
 */
function orderOf(request: TmSearchRequest): string {
  return JSON.stringify(request.body['orderBy'] ?? null);
}

/**
 * What identifies a query's rows: the canonical URL's path, the canonical
 * query less the shown columns and the view, which change what shows of
 * the rows but not which rows, and a drill-through list's fixed filter. The
 * members print in order of their names at every depth, so two equal
 * queries print the same however they were built.
 *
 * @param canonical - The canonical URL.
 * @param query - The canonical query.
 * @param list - A drill-through list's fixed filter; `null` for none.
 * @returns The identity.
 */
function rowsIdentity(canonical: string, query: TmSearchQuery, list: string | null): string {
  // A member set to undefined drops out of the JSON.
  const rows = { ...query, cols: undefined, view: undefined };
  const path = canonical.split(/[?#]/)[0] ?? '';
  return JSON.stringify({ list, path, query: rows }, (_, value: unknown) =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );
}

/**
 * Whether rows read earlier carry every term a select names: each of its
 * terms is one of their columns, by the same folding as the re-read rule.
 * A returning page restores remembered rows only when they do.
 *
 * @param set - The rows.
 * @param select - The select.
 * @returns Whether they do.
 *
 * @example
 * ```ts
 * tmSearchCovers(set, 'Id,Code'); // true for rows read under `Id,Code,Name`
 * ```
 */
export function tmSearchCovers(set: TmQueryRowSet, select: TmJson | undefined): boolean {
  const had = new Set(set.columns.flatMap((column) => tmSearchTerms(column.name)));
  return tmSearchTerms(select).every((term) => had.has(term));
}

/**
 * The snapshot's rows, when they answer the query a page returns to: the
 * same rows (the same path, query and fixed filter, whatever the columns
 * and the view), read in the same form, under a select that covers the
 * request's, and, for a list or a search tree, under a request the re-read
 * rule finds the rebuilt one needs no read of its own. Rows that answer one
 * language alone restore under no other. A browse tree read in another order
 * restores, but reads again.
 *
 * @param snapshot - The page's snapshot.
 * @param now - The query the page returns to, and its request.
 * @returns The rows, or `null` when they do not answer it.
 *
 * @example
 * ```ts
 * ɵtmSearchRemembered(snapshot, { canonical, query, list: null, request, slot: 1 }); // { result, reordered: false }
 * ```
 */
export function ɵtmSearchRemembered(snapshot: TmSearchSnapshot, now: ɵTmSearchNow): ɵTmSearchRemembered | null {
  const remembered = snapshot.result;
  const browse = now.request.tree === 'browse';
  if (
    remembered === null ||
    browse !== (snapshot.request === null) ||
    (remembered.slot ?? now.slot) !== now.slot ||
    rowsIdentity(snapshot.canonical, snapshot.query, now.list) !== rowsIdentity(now.canonical, now.query, now.list) ||
    !tmSearchCovers(remembered.set, now.request.body['select']) ||
    (snapshot.request !== null && tmSearchRereads({ ...now.request, ...snapshot.request }, now.request))
  ) {
    return null;
  }
  const order = BROWSE_ORDERS.get(remembered);
  return { result: remembered, reordered: browse && order !== undefined && order !== orderOf(now.request) };
}

/**
 * What a page remembers of itself: the query, its canonical URL, the last
 * request, and the rows on screen while they answer the query (a failure
 * leaves the rows it keeps, else none); the ids in the order they show, the
 * selection, the row last opened else the highlighted one, a browse tree's
 * expansion and the tiles' offset. A browse tree keeps no request, and its
 * rows are every row it read, the children loaded on expand included; a
 * search tree's ids are its matches alone, in the order read, which a
 * details page steps through as it steps through a list's.
 *
 * @param page - What the page remembers itself from.
 * @returns The snapshot.
 *
 * @example
 * ```ts
 * pageState.remember(key, ɵtmSearchSnapshot(page), { keepStale: true });
 * ```
 */
export function ɵtmSearchSnapshot(page: ɵTmSearchPage): TmSearchSnapshot {
  const { key, result, shown, tree } = page;
  // --- The rows, while they answer the query: the same rows, read under a select that still covers it ---
  const answers =
    result !== null && key !== null && result.key.canonical === key.canonical && (result.key.cols === key.cols || !tmSearchRereads(result.key.request, key.request));
  const request = answers ? result.key.request : (key?.request ?? page.request);
  const browse = request?.tree === 'browse';
  const set = !answers ? null : browse && tree !== null ? tree.merged(result) : result.set;
  const snapshot: TmSearchSnapshot = {
    entity: page.entity,
    query: page.query,
    canonical: page.canonical,
    request: request === null || browse ? null : { route: request.route, body: request.body },
    result:
      set === null
        ? null
        : { set, ...(result!.ancestors !== null && { ancestors: result!.ancestors }), total: browse ? shown.rows.length : result!.total, capped: result!.capped, ...(result!.localized && { slot: result!.key.slot }) },
    ids: !answers ? [] : shown.form === 'search' ? shown.matches.map((row) => row.id) : [...page.visibleIds],
    selection: page.selection,
    highlight: page.highlight,
    // A browse tree's expansion alone: a search tree's is every present parent, which a later browse tree must not take.
    ...(shown.form === 'browse' && tree !== null && { expanded: [...tree.expanded()] }),
    ...(page.scroll !== undefined && { scroll: page.scroll }),
  };
  if (browse && snapshot.result !== null) {
    BROWSE_ORDERS.set(snapshot.result, orderOf(result!.key.request));
  }
  return snapshot;
}

/**
 * A return's rows: the snapshot's rows as the result of the resolved
 * request's read, when they answer it, and whether they show under a read
 * that refreshes them, as stale rows or rows read in another order do. The
 * restore is reported.
 *
 * @param snapshot - The page's snapshot.
 * @param now - The query the page returns to, its request and the read's key.
 * @param telemetry - Where the restore is reported.
 * @returns The result and whether it is read again; `null` when the rows do not answer.
 *
 * @example
 * ```ts
 * ɵtmSearchRestore(snapshot, { canonical, query, list: null, request, slot: 1, identity, generation: 0, stale: false }, telemetry);
 * ```
 */
export function ɵtmSearchRestore(
  snapshot: TmSearchSnapshot,
  now: ɵTmSearchReturning,
  telemetry: TmTelemetry,
): { readonly result: TmSearchResult; readonly stale: boolean } | null {
  const remembered = ɵtmSearchRemembered(snapshot, now);
  if (remembered === null) {
    return null;
  }
  const { set, ancestors, total, capped, slot } = remembered.result;
  const key: TmSearchReadKey = { canonical: now.identity, cols: JSON.stringify(now.query.cols ?? null), request: now.request, generation: now.generation, slot: now.slot, source: 'restore' };
  const stale = remembered.reordered || now.stale;
  telemetry.event('tm.search.restored', { stale, rows: set.rows.length });
  return { result: { ok: true, key, set, ancestors: ancestors ?? null, total, capped, localized: slot !== undefined }, stale };
}

/**
 * A page's snapshot in the tab's page state; `null` for none. Internal to
 * the search page, which reads it as it opens once this code has loaded.
 *
 * @param injector - The injector the page state comes from.
 * @param key - The page's key.
 * @returns The snapshot.
 *
 * @example
 * ```ts
 * ɵtmSearchRecall(injector, tmPageStateKey('/17/centers')); // the snapshot, or null
 * ```
 */
export function ɵtmSearchRecall(injector: Injector, key: TmPageStateKey): TmSearchSnapshot | null {
  return injector.get(TmPageState).recall<TmSearchSnapshot>(key) ?? null;
}

/**
 * What the search page is to its return, which it hands itself as: the
 * members the return reads to restore and to remember the page. Internal to
 * the search page.
 */
export interface ɵTmSearchReturnHost {
  /** The page's key in the tab's page state. */
  readonly from: TmPageStateKey;
  /** The entity's descriptor. */
  readonly descriptor: Signal<TmEntityDescriptor>;
  /** The query state. */
  readonly state: Signal<TmSearchState>;
  /** The state's canonical URL. */
  readonly canonical: Signal<string>;
  /** What identifies the state's rows, which keys the read. */
  readonly identity: Signal<string>;
  /** The refresh generation. */
  readonly generation: Signal<number>;
  /** The read's key; `null` while the query reads nothing. */
  readonly key: Signal<TmSearchReadKey | null>;
  /** What the page holds of the reads: the result on screen and the last read's failure. */
  readonly held: Signal<{ readonly result: TmSearchResult | null; readonly failure: TmSearchFailure | null }>;
  /** The rows request; `null` for none. */
  readonly request: Signal<TmSearchRequest | null>;
  /** The rows on screen and the tree they form. */
  readonly shown: Signal<TmSearchShown>;
  /** The tree's model, for a tree entity once its code has loaded; `null` otherwise. */
  readonly treeModel: Signal<ɵTmSearchTreeModel | null>;
  /** The ids of the rows on screen in the order they show. */
  readonly visibleIds: Signal<readonly TmId[]>;
  /** The selected rows' ids. */
  readonly selection: Signal<ReadonlySet<TmId>>;
  /** The highlighted row's id; `null` for none. */
  readonly highlight: Signal<TmId | null>;
  /** The row the user last opened from the page; `null` for none. */
  readonly lastOpened: TmId | null;
  /** The view the rows show in. */
  readonly view: Signal<TmSearchView>;
  /** The tiles view, while the page shows it and its chunk has landed. */
  readonly tilesView: Signal<ɵTmSearchTiles | undefined>;
  /** The results read from the server, as against restored from memory. */
  readonly fetched: WeakSet<TmSearchResult>;
}

/**
 * A search page's side of the tab's page state: the rows a return
 * restores, and the snapshot the page remembers as it is left, before it
 * opens a row, and when fresh rows replace stale ones; a read refused as
 * forbidden or not found forgets the page instead. Internal to the search
 * page, which makes one in its injection context once this code has loaded;
 * a picker's advanced search makes none.
 */
export class ɵTmSearchReturn {
  readonly #host: ɵTmSearchReturnHost;
  readonly #pageState = inject(TmPageState);
  readonly #l10n = inject(TmLocalization);
  readonly #telemetry = inject(TmTelemetry);

  /** The tiles' offset last read while the page showed them, which the page remembers as it is destroyed. */
  #tilesOffset: number | undefined;

  /**
   * Makes the page's return, in the page's injection context.
   *
   * @param host - What the page hands it.
   */
  constructor(host: ɵTmSearchReturnHost) {
    this.#host = host;

    // --- A read the server refused as forbidden or not found leaves no page state, so the next return is a first
    // load (spec 0030 §15.1) ---
    effect(() => {
      const kind = host.held().failure?.error.kind;
      if (kind === 'forbidden' || kind === 'not-found') {
        untracked(() => this.#pageState.forget(host.from));
      }
    });

    // --- Fresh rows over a stale page state replace it, which clears its mark (spec 0030 §15.2) ---
    effect(() => {
      const result = host.held().result;
      untracked(() => {
        if (result !== null && host.fetched.has(result) && this.#pageState.isStale(host.from)) {
          this.remember(false);
        }
      });
    });

    // --- The page remembers itself as it goes ---
    inject(DestroyRef).onDestroy(() => this.remember(true, true));
  }

  /**
   * The rows a return restores from the page's snapshot, as the result of
   * the resolved request's read, when they answer it; reported. A tree's
   * rows restore only once its model is made.
   *
   * @param snapshot - The page's snapshot.
   * @returns The result and whether a read refreshes it, as stale rows or rows read in another order need; `null` when the rows do not answer.
   */
  restore(snapshot: TmSearchSnapshot): { readonly result: TmSearchResult; readonly stale: boolean } | null {
    const host = this.#host;
    const state = untracked(host.state);
    const request = untracked(host.request);
    if (request === null || (request.tree !== null && untracked(host.treeModel) === null)) {
      return null;
    }
    return ɵtmSearchRestore(
      snapshot,
      {
        canonical: untracked(host.canonical),
        query: state.query,
        list: state.listFilter ?? null,
        request,
        slot: untracked(this.#l10n.contentSlot),
        identity: untracked(host.identity),
        generation: untracked(host.generation),
        stale: this.#pageState.isStale(host.from),
      },
      this.#telemetry,
    );
  }

  /**
   * Remembers the page as it opens a row in this tab, and starts loading the
   * pager of the details page the row opens, so its code comes beside the
   * navigation and the record's read. A declared row link may lead
   * anywhere, so it starts no load; the details page loads the pager itself
   * when it is not in yet, and says nothing of one that fails.
   */
  open(): void {
    this.remember();
    // Spec 0031 §12.1: the search page's open starts the pager's load, and no other navigation does.
    if (untracked(this.#host.descriptor).declaration['rowLink'] === undefined) {
      import('@tellma/core/details').then((details) => details.ɵtmDetailsPagingLoader.load()).catch(() => undefined);
    }
  }

  /**
   * Remembers the page in the tab's page state, keeping a stale mark a
   * write set meanwhile; after a read refused as forbidden or not found,
   * forgets it instead. A list whose link is not valid remembers nothing.
   * The tiles' offset is read while the page shows: a page being destroyed
   * has left the document, where every offset reads 0, so it remembers the
   * offset last read.
   *
   * @param keepStale - Whether a stale mark stays: not when fresh rows replace stale ones.
   * @param leaving - Whether the page is being destroyed.
   */
  remember(keepStale = true, leaving = false): void {
    const host = this.#host;
    untracked(() => {
      if (host.state().payloadInvalid) {
        return;
      }
      const kind = host.held().failure?.error.kind;
      if (kind === 'forbidden' || kind === 'not-found') {
        this.#pageState.forget(host.from);
        return;
      }
      const tiles = host.view() === 'tiles';
      if (!leaving) {
        this.#tilesOffset = tiles ? host.tilesView()?.scrollOffset() : undefined;
      }
      const snapshot = ɵtmSearchSnapshot({
        entity: host.descriptor().name,
        query: host.state().query,
        canonical: host.canonical(),
        key: host.key(),
        result: host.held().result,
        request: host.request(),
        shown: host.shown(),
        tree: host.treeModel(),
        visibleIds: host.visibleIds(),
        selection: [...host.selection()],
        highlight: host.lastOpened ?? host.highlight(),
        scroll: tiles ? this.#tilesOffset : undefined,
      });
      // A volatile entity's rows are held stale, so a return reads them again.
      this.#pageState.remember(host.from, snapshot, { keepStale, volatile: host.descriptor().declaration['volatile'] === true });
    });
  }
}
