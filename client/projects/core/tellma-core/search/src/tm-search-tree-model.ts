// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, DestroyRef, effect, inject, linkedSignal, signal, untracked, type Injector, type Signal, type Type } from '@angular/core';
import { TmApi, TmApiError, TmDisplayNames, TmLocalization, TmTelemetry, type TmEntityDescriptor, type TmId, type TmJson, type TmPlanRow, type TmQueryRowSet } from '@tellma/core';
import { TmTreeExpansion, type TmPageStateKey } from '@tellma/core/memory';
import type { TmMenuGroup } from '@tellma/core-ui/menu';

import { tmSearchUpdate, type TmSearchHistory, type TmSearchTransition } from './tm-search-change';
import type { TmSearchShown, ɵTmSearchTreeView } from './tm-search-grid-page';
import { tmSearchEffective, tmSearchIsActivatable, type TmSearchMode, type TmSearchSetting, type TmSearchState, type TmSearchView } from './tm-search-model';
import type { TmSearchFailure, TmSearchReadSource, TmSearchResult, TmSearchWire } from './tm-search-read';
import type { TmSearchRequest } from './tm-search-request';
import {
  tmSearchCells,
  tmSearchDescendants,
  tmSearchHasChildren,
  tmSearchIdsBucket,
  tmSearchInactive,
  tmSearchParentOf,
  tmSearchParents,
  tmSearchPrune,
  tmSearchRemaining,
  tmSearchTreeRows,
  tmSearchVisibleIds,
} from './tm-search-tree';
import { ɵTmSearchTreePart } from './tm-search-tree-part';
import { ɵTM_SEARCH_TREE_STRINGS_EN } from './tm-search-tree-strings';

// A tree entity's rows on the search page (spec 0030 §16), in a chunk the
// page loads beside its first read when the entity is a tree, so a flat
// entity's page never downloads it: the rows a browse tree keeps and a
// search tree's context rows, the children loaded on expand in batches, the
// expansion with its memory, the list a tree too large to load at once
// shows instead, and the Tree or List toggle with the notes beside the
// rows, with their strings. The page hands itself as the model's host; the
// tree views bind what the model derives.

/**
 * What the search page is to its tree model, which it hands itself as: the
 * members the model reads, and the change it applies. Internal to the
 * search page.
 */
export interface ɵTmSearchTreeHost {
  /** The page's mode: a picker remembers no expansion. */
  readonly mode: TmSearchMode;
  /** The page's key, which keys its remembered expansion. */
  readonly from: TmPageStateKey;
  /** What the page holds of the reads: the result on screen, `null` for none, and the last read's failure, `null` after a read that answered. */
  readonly held: Signal<{ readonly result: TmSearchResult | null; readonly failure: TmSearchFailure | null }>;
  /** The rows request, whose form shows while no result is held; `null` for none. */
  readonly request: Signal<TmSearchRequest | null>;
  /** The entity's descriptor. */
  readonly descriptor: Signal<TmEntityDescriptor>;
  /** The page's setting. */
  readonly setting: Signal<TmSearchSetting>;
  /** The query state. */
  readonly state: Signal<TmSearchState>;
  /** The view the rows show in. */
  readonly view: Signal<TmSearchView>;
  /** Each row set's planned rows, built once per set while the plan stays. */
  readonly rowsOf: Signal<(set: TmQueryRowSet) => readonly TmPlanRow[]>;
  /** The result a return restored from the page state; `null` for none. */
  readonly restored: TmSearchResult | null;
  /**
   * The page's remembered expansion, oldest first, untracked; a picker's own expansion.
   *
   * @returns The ids.
   */
  remembered(): ReadonlySet<TmId>;
  /**
   * Applies a transition of the query state.
   *
   * @param transition - The transition.
   * @param source - What the read it starts reports.
   * @param history - How the URL reaches history; the transition's own when omitted.
   */
  apply(transition: TmSearchTransition, source: TmSearchReadSource, history?: TmSearchHistory | null): void;
}

/** The children a browse tree loaded on expand since its result landed. */
interface TmSearchAppended {
  /** The children's row sets, oldest first. */
  readonly sets: readonly TmQueryRowSet[];
  /** The ids whose children were loaded. */
  readonly loaded: ReadonlySet<TmId>;
}

/** No ids. */
const NO_IDS: ReadonlySet<TmId> = new Set();

/** No rows. */
const NOTHING_SHOWN: TmSearchShown = { form: null, rows: [], matches: [], context: NO_IDS, set: null };

/**
 * A browse tree's rows with its context rows: read without inactive rows,
 * the inactive rows the read kept because they hold an active row.
 *
 * @param rows - The kept rows.
 * @param activeOnly - Whether the read left inactive rows out.
 * @returns The rows, and the context rows' ids.
 */
function browse(rows: readonly TmPlanRow[], activeOnly: boolean): { readonly rows: readonly TmPlanRow[]; readonly context: ReadonlySet<TmId> } {
  const context = activeOnly ? rows.filter(tmSearchInactive) : [];
  return { rows, context: context.length === 0 ? NO_IDS : new Set(context.map((row) => row.id)) };
}

/**
 * A search page's remembered expansion, with this tab's changes not yet
 * written, read once. Internal to the search page, which reads it so once
 * the tree's code has loaded.
 *
 * @param injector - The injector the memory comes from.
 * @param page - The page's key.
 * @returns The expanded ids, oldest first.
 *
 * @example
 * ```ts
 * ɵtmSearchExpanded(injector, tmPageStateKey('/17/centers')); // Set {1, 12}
 * ```
 */
export function ɵtmSearchExpanded(injector: Injector, page: TmPageStateKey): ReadonlySet<TmId> {
  return untracked(injector.get(TmTreeExpansion).expanded(page));
}

/**
 * A search page's tree: what its rows show and how they expand. Internal to
 * the search page, which makes one in its injection context the first time
 * its entity is a tree.
 */
export class ɵTmSearchTreeModel {
  readonly #host: ɵTmSearchTreeHost;
  readonly #api = inject(TmApi);
  readonly #names = inject(TmDisplayNames);
  readonly #l10n = inject(TmLocalization);
  readonly #telemetry = inject(TmTelemetry);
  readonly #trees = inject(TmTreeExpansion);

  /** The result on screen; `null` for none. */
  readonly #result = computed(() => this.#host.held().result);

  /** Aborts the children's loads in flight when the page goes. */
  readonly #loads = new AbortController();

  /** The expansion a return restores to the first result that lands, if a browse tree's; `null` once taken, or for none. */
  #returned: readonly TmId[] | null = null;

  /** A picker's own expansion, which its next browse read names, since a picker remembers none. */
  #picker: ReadonlySet<TmId> = NO_IDS;

  /** Whether a tree too large to load at once shows as a list this visit. */
  readonly #fallback = signal(false);

  /**
   * The children a browse tree loaded on expand, which a new result clears.
   * A read's own parents count as loaded, so a parent that got no children
   * back is a leaf; a restored tree's loaded parents are those whose children
   * it holds, so a parent remembered without its children loads them again.
   */
  readonly #appended = linkedSignal<TmSearchResult | null, TmSearchAppended>({
    source: () => this.#result(),
    computation: (result) => {
      if (result === null || result.key.request.tree !== 'browse') {
        return { sets: [], loaded: NO_IDS };
      }
      if (result === this.#host.restored) {
        return { sets: [], loaded: tmSearchParents(untracked(this.#host.rowsOf)(result.set)) };
      }
      const parents = result.key.request.body['parentIds'];
      return { sets: [], loaded: new Set(Array.isArray(parents) ? (parents as TmId[]) : []) };
    },
  });

  /**
   * A tree's rows: a browse tree's roots and loaded children, each kept only
   * under a kept parent, read without inactive rows but for the inactive
   * ones that hold an active row, which are its context rows; a search
   * tree's matches, then their ancestors that did not match as context rows.
   * Their wire cells line up with them for the tiles.
   */
  readonly shown: Signal<TmSearchShown> = computed<TmSearchShown>(() => {
    const result = this.#result();
    const form = result?.key.request.tree ?? null;
    if (result === null || form === null) {
      return NOTHING_SHOWN;
    }
    const rowsOf = this.#host.rowsOf();
    // --- Every row read, with its cells in the result's columns: every read of one tree answers the same select ---
    const sets = form === 'search' ? [result.set, ...(result.ancestors === null ? [] : [result.ancestors])] : [result.set, ...this.#appended().sets];
    const cells = new Map<TmPlanRow, readonly TmJson[]>();
    const all: TmPlanRow[] = [];
    for (const set of sets) {
      const aligned = tmSearchCells(result.set.columns, set);
      rowsOf(set).forEach((row, index) => {
        all.push(row);
        cells.set(row, aligned[index]!);
      });
    }
    // --- The tree's rows ---
    const matches = form === 'search' ? rowsOf(result.set) : null;
    const tree = matches === null ? browse(tmSearchPrune(all), this.#activeOnly()) : tmSearchTreeRows(matches, result.ancestors === null ? [] : rowsOf(result.ancestors));
    const set = { columns: result.set.columns, rows: tree.rows.map((row) => cells.get(row)!) };
    return { form, rows: tree.rows, matches: matches ?? tree.rows, context: tree.context, set };
  });

  /**
   * The expanded rows: in a search tree, every present parent; in a browse
   * tree, a return's expansion when its result is the first to land, else
   * the user's expansion of the same rows kept across a re-read, else the
   * remembered expansion, read as the result lands.
   */
  readonly #expanded = linkedSignal<TmSearchResult | null, ReadonlySet<TmId>>({
    source: () => this.#result(),
    computation: (result, previous) => {
      if (result === null) {
        return previous?.value ?? NO_IDS;
      }
      // The return's expansion is the first result's to take, whatever its form, so a later browse tree never takes it.
      const returned = this.#returned;
      this.#returned = null;
      const form = result.key.request.tree;
      if (form === null) {
        return previous?.value ?? NO_IDS;
      }
      if (form === 'search') {
        return untracked(() => tmSearchParents([...this.#host.rowsOf()(result.set), ...(result.ancestors === null ? [] : this.#host.rowsOf()(result.ancestors))]));
      }
      if (returned !== null) {
        return new Set(returned);
      }
      if (previous !== undefined && previous.source?.key.request.tree === 'browse' && previous.source.key.canonical === result.key.canonical) {
        return previous.value;
      }
      return new Set(untracked(() => this.#host.remembered()));
    },
  });

  /** The expanded rows' ids. */
  readonly expanded: Signal<ReadonlySet<TmId>> = this.#expanded.asReadonly();

  /** Whether the held result is an activatable tree's read without its inactive rows, so only active rows count. */
  readonly #activeOnly = computed(() => tmSearchIsActivatable(this.#host.descriptor()) && this.#result()?.key.request.body['includeInactive'] !== true);

  /** Which browse rows may load children on expand: by their subtree counts, until their children are loaded. */
  readonly #hasChildren = computed(() => {
    const loaded = this.#appended().loaded;
    const activeOnly = this.#activeOnly();
    return (row: TmPlanRow): boolean => tmSearchHasChildren(row, loaded, activeOnly);
  });

  /**
   * The tree the views bind: the held result's form, else, while no result
   * is held, the request's, so a tree's first load and its states show in
   * the tree's place; `null` while the rows show as a list.
   */
  readonly view: Signal<ɵTmSearchTreeView | null> = computed<ɵTmSearchTreeView | null>(() => {
    const result = this.#result();
    const form = result !== null ? result.key.request.tree : (this.#host.request()?.tree ?? null);
    if (form === null) {
      return null;
    }
    const context = this.shown().context;
    return {
      form,
      parentId: tmSearchParentOf,
      hasChildren: form === 'browse' ? this.#hasChildren() : undefined,
      loadChildren: form === 'browse' ? this.#loadChildren : undefined,
      expanded: this.expanded,
      expand: (ids) => this.#expand(ids as ReadonlySet<TmId>),
      context: (row) => context.has(row.id),
      hasContext: context.size > 0,
    };
  });

  /** The ids of a tree's rows in the order it shows them: depth first through the expanded ones. */
  readonly visibleIds: Signal<readonly TmId[]> = computed(() => tmSearchVisibleIds(this.shown().rows, this.#expanded()));

  /** Whether the notice of a tree too large to load at once shows: while the list it fell back to does. */
  readonly notice: Signal<boolean> = computed(() => this.#fallback() && this.#host.state().query.list === true);

  /** Which legend shows under the rows, while context rows do: a search tree's for its ancestors, a browse tree's for its inactive rows. */
  readonly legend: Signal<'browse' | 'search' | null> = computed(() => (this.shown().context.size > 0 ? this.shown().form : null));

  /** The Tree/List toggle's value. */
  readonly listChoice: Signal<'tree' | 'list'> = computed(() => (tmSearchEffective(this.#host.setting(), this.#host.state().query).tree ? 'tree' : 'list'));

  /** The Tree/List choice as a group of the More menu, where the toggle folds below `sm`: the choice shown checked. */
  readonly choice: Signal<TmMenuGroup> = computed(() => {
    const list = this.listChoice() === 'list';
    const text = (key: string): string => this.#l10n.ɵtext(`tm.searchTree.${key}`)();
    return {
      group: true,
      label: text('treeOrList'),
      items: [false, true].map((value) => ({
        id: value ? 'search.list' : 'search.tree',
        label: text(value ? 'list' : 'tree'),
        role: 'radio' as const,
        checked: value === list,
        action: () => {
          if (value !== list) {
            this.setList(value);
          }
        },
      })),
    };
  });

  /** The component the page renders the tree's parts with: the Tree/List toggle, the too-large notice and the legend. */
  readonly part: Type<unknown> = ɵTmSearchTreePart;

  /**
   * Makes the tree model, in the page's injection context.
   *
   * @param host - What the page hands it.
   */
  constructor(host: ɵTmSearchTreeHost) {
    this.#host = host;
    // The tree's own strings ship with its chunk.
    this.#l10n.ɵregisterStrings('searchTree', ɵTM_SEARCH_TREE_STRINGS_EN);

    // --- A tree too large to load at once shows as a list this visit, says so, and writes no preference (spec 0030
    // §16.2) ---
    effect(() => {
      const failure = host.held().failure;
      if (failure?.error.kind === 'limit' && failure.key.request.tree === 'browse') {
        untracked(() => {
          this.#fallback.set(true);
          host.apply({ ...tmSearchUpdate(host.setting(), host.state(), { list: true }), preferences: {} }, 'load', 'replace');
          this.#telemetry.event('tm.search.tree-fallback');
        });
      }
    });

    // --- The children's loads in flight end with the page ---
    inject(DestroyRef).onDestroy(() => this.#loads.abort());
  }

  /** A picker's own expansion, which its next browse read names. */
  get pickerExpanded(): ReadonlySet<TmId> {
    return this.#picker;
  }

  /**
   * Takes the expansion a return restores, which the first result to land
   * takes if it is a browse tree's.
   *
   * @param expanded - The snapshot's expansion; `null` for none.
   */
  restore(expanded: readonly TmId[] | null): void {
    this.#returned = expanded;
  }

  /**
   * Shows a tree entity's rows as its tree or as its list, from the toggle,
   * which writes the list choice into the view preference; either way the
   * page goes back to the first. The user's own choice ends a fallback's
   * list.
   *
   * @param list - Whether the rows show as a list.
   */
  setList(list: boolean): void {
    this.#fallback.set(false);
    this.#host.apply(tmSearchUpdate(this.#host.setting(), this.#host.state(), { list: list ? true : undefined }), 'load');
    this.#telemetry.event('tm.search.view-changed', { view: untracked(this.#host.view), list });
  }

  /**
   * Reports a browse tree's first read, which restores the remembered expansion's children with the roots.
   *
   * @param request - The read's request.
   * @param duration - How long it took, in milliseconds.
   */
  timeRead(request: TmSearchRequest, duration: number): void {
    if (request.tree === 'browse') {
      const parents = request.body['parentIds'];
      this.#telemetry.timing('tm.search.tree-load', duration, { ids: tmSearchIdsBucket(Array.isArray(parents) ? parents.length : 0), kind: 'restore' });
    }
  }

  /**
   * Every row a browse tree read, the children loaded on expand included,
   * as one set in the result's columns: what a snapshot remembers.
   *
   * @param result - The result.
   * @returns The set.
   */
  merged(result: TmSearchResult): TmQueryRowSet {
    const reads = [result.set, ...untracked(this.#appended).sets];
    return { columns: result.set.columns, rows: reads.flatMap((read) => tmSearchCells(result.set.columns, read)) };
  }

  /**
   * Loads the children of a batch of expanded browse rows: one parent read
   * per `maxIds` of them, as the held result's request reads, but for the
   * roots; their rows join the tree. A failure rejects, so the view
   * collapses the batch and says so; the rows of a result no longer held
   * are dropped.
   *
   * @param rows - The expanded rows.
   */
  readonly #loadChildren = async (rows: readonly TmPlanRow[]): Promise<void> => {
    const result = untracked(this.#result);
    if (result === null || result.key.request.tree !== 'browse' || rows.length === 0) {
      return;
    }
    const started = performance.now();
    const descriptor = untracked(this.#host.descriptor);
    const ids = rows.map((row) => row.id);
    const { route, body } = result.key.request;
    const batch = Math.max(1, descriptor.limits.maxIds);
    const sets: TmQueryRowSet[] = [];
    try {
      for (let at = 0; at < ids.length; at += batch) {
        const wire = await this.#api.read<TmSearchWire>(route, { ...body, parentIds: ids.slice(at, at + batch), includeRoots: false }, { signal: this.#loads.signal });
        // A details page opened from these rows renders its title at once.
        this.#names.remember(descriptor.name, wire.rows);
        sets.push(wire.rows);
      }
    } catch (caught) {
      if (!(caught instanceof TmApiError)) {
        this.#telemetry.error(caught, { area: 'tm.search' });
      }
      throw caught;
    }
    this.#telemetry.timing('tm.search.tree-load', performance.now() - started, { ids: tmSearchIdsBucket(ids.length), kind: 'expand' });
    // Children of rows a newer result replaced have nowhere to go.
    if (untracked(this.#result) === result) {
      this.#appended.update(({ sets: before, loaded }) => ({ sets: [...before, ...sets], loaded: new Set([...loaded, ...ids]) }));
    }
  };

  /**
   * Takes the expansion a tree's view emits. In a browse tree, an expand is
   * remembered as one toggle; a collapse replaces the remembered expansion
   * with what stays, the collapsed rows' loaded descendants left out, and
   * collapses them on screen too, so the next visit and the next expand
   * show the same tree. A search tree's expansion is remembered nowhere.
   *
   * @param ids - The expanded ids.
   */
  #expand(ids: ReadonlySet<TmId>): void {
    const before = untracked(this.#expanded);
    const result = untracked(this.#result);
    if (result?.key.request.tree !== 'browse') {
      this.#expanded.set(ids);
      return;
    }
    // --- The collapsed rows' loaded descendants close with them ---
    const rowsOf = untracked(this.#host.rowsOf);
    const loaded = [result.set, ...untracked(this.#appended).sets].flatMap((set) => rowsOf(set));
    const collapsed = [...before].filter((id) => !ids.has(id));
    const added = [...ids].filter((id) => !before.has(id));
    const closed = tmSearchDescendants(loaded, collapsed);
    const next = collapsed.length === 0 ? ids : new Set([...ids].filter((id) => !closed.has(id)));
    this.#expanded.set(next);
    if (this.#host.mode === 'picker') {
      this.#picker = next;
      return;
    }
    // --- The memory: a collapse replaces it, an expand toggles one id ---
    if (collapsed.length > 0) {
      this.#trees.replace(this.#host.from, tmSearchRemaining(this.#host.remembered(), collapsed, loaded));
    }
    for (const id of added) {
      this.#trees.toggle(this.#host.from, id, true);
    }
  }
}
