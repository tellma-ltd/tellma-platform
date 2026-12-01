// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { Location, NgComponentOutlet } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  ElementRef,
  inject,
  Injector,
  PendingTasks,
  input,
  linkedSignal,
  resource,
  runInInjectionContext,
  signal,
  untracked,
  viewChild,
  ViewContainerRef,
  type InputSignal,
  type OnInit,
  type Signal,
  type Type,
  type WritableSignal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, NavigationStart, Router, RouterLink } from '@angular/router';
import CircleAlert from 'lucide/dist/esm/icons/circle-alert.mjs';
import Columns3 from 'lucide/dist/esm/icons/columns-3.mjs';
import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs';
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs';
import Funnel from 'lucide/dist/esm/icons/funnel.mjs';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs';
import Link from 'lucide/dist/esm/icons/link.mjs';
import ListTree from 'lucide/dist/esm/icons/list-tree.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import SearchX from 'lucide/dist/esm/icons/search-x.mjs';
import Table2 from 'lucide/dist/esm/icons/table-2.mjs';
import {
  TmApi,
  TmApiError,
  TmDisplayNames,
  TmEntities,
  TmLocalization,
  TmPageActions,
  TmPageContexts,
  TmPermissions,
  TmPreferences,
  TmShortcuts,
  TmTelemetry,
  TmUrls,
  type TmActionResult,
  type TmColumnInput,
  type TmColumnPlan,
  type TmContextError,
  type TmEntityDeclarationInput,
  type TmEntityDescriptor,
  type TmId,
  type TmJson,
  type TmJsonObject,
  type TmJsonSchema,
  type TmLazyComponent,
  type TmPlanRow,
  type TmQueryRowSet,
  type TmSearchContext,
  type TmSearchPageActionDeclaration,
  type TmSearchQuery,
  type TmSearchSnapshot,
  type TmSelectPlan,
  type TmVisibleData,
  type ɵTmRouteDataInternal,
  ɵtmRoutedTenant,
} from '@tellma/core';
import { TmFormats, TmValue, tmGridColumnFor } from '@tellma/core/entity';
import { TmPageState, tmPageStateKey, TmTreeExpansion } from '@tellma/core/memory';
import { TmBreakpoints, ɵtmControlSize } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import type { TmRowId } from '@tellma/core-ui/contracts';
import { TmCounter } from '@tellma/core-ui/counter';
import {
  TmGrid,
  TmGridColumn,
  TmGridDisplayDef,
  TmGridEmptyDef,
  TmGridHeaderAction,
  TmGridHeaderDef,
  TmGridHeaderEndDef,
  TmGridLoadingDef,
  TmGridRowEndHeaderDef,
  type TmGridDriverTarget,
  type TmGridRowActivation,
  type TmGridSort,
} from '@tellma/core-ui/grid';
import { TmIcon, TmIconRegistry } from '@tellma/core-ui/icon';
import { TmMenu, TmMenuTrigger, type TmMenuItem } from '@tellma/core-ui/menu';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmPager } from '@tellma/core-ui/pager';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { tmSearchCanonical, tmSearchQuiet, tmSearchText, tmSearchUrl } from './tm-search-canonical';
import { tmSearchApply, tmSearchResize, tmSearchUpdate, type TmSearchTransition } from './tm-search-change';
import { ɵTM_SEARCH_CONTEXT } from './tm-search-context';
import { tmSearchContextErrors, tmSearchDiagnose, tmSearchRefusedState } from './tm-search-diagnostics';
import type { TmSearchTabView, ɵTmSearchFilterPanelsApi, ɵTmSearchFiltersPage } from './tm-search-filters-host';
import type { TmSearchGridColumn, ɵTmSearchGridPage, ɵTmSearchTreeView } from './tm-search-grid-page';
import { TmSearchKeys } from './tm-search-keys';
import {
  TM_SEARCH_EXPRESSION_LABEL,
  tmSearchColumnKey,
  tmSearchEffective,
  tmSearchFilterable,
  tmSearchFilterCount,
  tmSearchIsActivatable,
  tmSearchIsExpression,
  tmSearchIsTree,
  tmSearchMaxPage,
  tmSearchPageSizes,
  tmSearchTilePaths,
  tmSearchTreeKeys,
  type TmSearchDeclaration,
  type TmSearchMode,
  type TmSearchSetting,
  type TmSearchState,
  type TmSearchView,
  type TmSearchWidth,
} from './tm-search-model';
import { TmSearchPageField } from './tm-search-page-field';
import { tmSearchColumnsKey, tmSearchPageSizeKey, tmSearchViewKey } from './tm-search-preferences';
import {
  tmSearchApiError,
  tmSearchArithmetic,
  tmSearchCovers,
  tmSearchRereads,
  tmSearchTotal,
  type TmSearchFailure,
  type TmSearchOutcome,
  type TmSearchReadKey,
  type TmSearchReadSource,
  type TmSearchResult,
  type TmSearchWire,
} from './tm-search-read';
import { tmSearchPlan, tmSearchRequest, type TmSearchRequest } from './tm-search-request';
import { tmSearchColumnsOf, tmSearchResolve, type TmSearchOpening, type TmSearchResolution } from './tm-search-resolve';
import { TmSearchState as TmSearchStateView, tmSearchStateMessage, type TmSearchRegionState } from './tm-search-state';
import { ɵTM_SEARCH_STRINGS_EN } from './tm-search-strings';
import { ɵTmSearchTabsMenu } from './tm-search-tabs-menu';
import { ɵTmSearchTiles } from './tm-search-tiles';
import {
  tmSearchCells,
  tmSearchDescendants,
  tmSearchHasChildren,
  tmSearchIdsBucket,
  tmSearchParentOf,
  tmSearchParents,
  tmSearchPrune,
  tmSearchRemaining,
  tmSearchTreeRows,
  tmSearchVisibleIds,
} from './tm-search-tree';
import { ɵTmSearchTreeGrid } from './tm-search-tree-grid';

// The search host (spec 0030 §3, §5, §7, §13.1, §13.4, §14, §19): the page
// of an entity's search route. It resolves the query state from the URL,
// plans its columns, and reads its rows through one resource keyed by the
// canonical query and a refresh generation, so a new key aborts the read in
// flight and leaving the page aborts it too. The held rows stay on screen
// under the progress bar while a new read runs; a failed read replaces them
// with its state, but for an offline re-read of the same query. The grid
// shows the plan's columns, links the display name and the navigations,
// orders by one column and filters by each column through its header's
// filter button; the tiles (§8), which load the first time the page shows
// them, show the same rows. The header holds the tabs (§2.4, in a form fixed
// per width) and the Filters button (§10); the toolbar holds Create, the
// declaration's page actions, Refresh, the pager and the view toggle (§3.4).
// The filter panels load on the first click of a filter button. The host
// publishes the page's context and its own page actions, and provides the
// context its parts read through `injectTmSearch()`.
//
// The page remembers itself in the tab's page state (§15) as it goes and
// before it opens a row, and a return renders the remembered rows with no
// request when they answer the resolved query, the selection, the
// highlight, the expansion and the tiles' offset with them. A tree entity's
// rows show as a tree (§16) unless the user chose the list: a browse tree
// loads the roots and the remembered expansion's children in one call, and
// loads children on expand, in batches; a search tree shows the matches
// inside their ancestors. The tree grid and the tree of tiles load the
// first time a tree shows.

/** What the host holds of the reads: the last result, the last failure, and whether rows were kept through an offline re-read. */
interface TmSearchHeld {
  /** The result on screen; `null` for none. */
  readonly result: TmSearchResult | null;
  /** The failure of the last read; `null` after a read that answered. */
  readonly failure: TmSearchFailure | null;
}

/**
 * What showed just before a run of text changes, so an accidental key is
 * free to undo: the query whole, the read's key, the result it answered and
 * the highlighted row.
 */
interface TmSearchAnchor {
  /** The query, the page included. */
  readonly query: TmSearchQuery;
  /** The read's key; `null` while the query read nothing. */
  readonly key: TmSearchReadKey | null;
  /** The result that answered the key; `null` when none had landed, so a restore reads again. */
  readonly result: TmSearchResult | null;
  /** The highlighted row's id. */
  readonly highlight: TmId | null;
  /** The tiles' scroll offset while they showed; `null` for the grid, which restores its own. */
  readonly scroll: number | null;
}

/** An Enter that arrived before the result for the field's text: the first row opens when that result lands. */
interface TmSearchPending {
  /** Whether the row opens in a new tab (Mod+Enter). */
  readonly newTab: boolean;
}

/** A return to the page: this page's snapshot, and the result rebuilt from it when its rows answer the resolved query. */
interface TmSearchReturn {
  /** This page's snapshot in the tab's page state; `null` for none. */
  readonly snapshot: TmSearchSnapshot | null;
  /** The snapshot's rows as a result of the resolved query's read; `null` when they do not answer it. */
  readonly result: TmSearchResult | null;
  /** Whether the remembered rows must be read again, which they then show under until the read lands. */
  readonly stale: boolean;
}

/** The rows on screen and the tree they form. */
interface TmSearchShown {
  /** The tree's form: a browse tree, a search tree, or `null` for a flat list. */
  readonly form: 'browse' | 'search' | null;
  /** The rows the view binds: a list's rows, a browse tree's kept rows, a search tree's matches and then its context rows. */
  readonly rows: readonly TmPlanRow[];
  /** The rows the query matched: the rows but a search tree's context rows. */
  readonly matches: readonly TmPlanRow[];
  /** A search tree's context rows' ids. */
  readonly context: ReadonlySet<TmId>;
  /** The rows' wire cells, aligned with them, which the tiles name the rows by. */
  readonly set: TmQueryRowSet | null;
}

/** The children a browse tree loaded on expand since its result landed. */
interface TmSearchAppended {
  /** The children's row sets, oldest first. */
  readonly sets: readonly TmQueryRowSet[];
  /** The ids whose children were loaded: the result's parents, then each batch's. */
  readonly loaded: ReadonlySet<TmId>;
}

/** An answer the anchor or a return restores with no request: its key, its result, and the source its timing reports. */
interface TmSearchPrefilled {
  /** The key, which the loader answers with the result. */
  readonly key: TmSearchReadKey;
  /** The result. */
  readonly result: TmSearchResult;
  /** An undo anchor's restore, or a return to the page. */
  readonly source: 'anchor' | 'restore';
}

/** No result and no failure: what shows before the first read lands. */
const NOTHING_HELD: TmSearchHeld = { result: null, failure: null };

/** No rows on screen. */
const NOTHING_SHOWN: TmSearchShown = { form: null, rows: [], matches: [], context: new Set(), set: null };

/** No ids. */
const NO_IDS: ReadonlySet<TmId> = new Set();

/**
 * The query a read answered: its key's identity holds the canonical query,
 * less the shown columns and the view.
 *
 * @param key - The read's key.
 * @returns The query.
 */
function answered(key: TmSearchReadKey): TmSearchQuery {
  return (JSON.parse(key.canonical) as { readonly query: TmSearchQuery }).query;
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
 * A grid row's id, from the key the grid stamps on the row's element: `#`
 * and the digits for a number, `$` and the text for a text.
 *
 * @param key - The key.
 * @returns The id, or `null` for no key.
 */
function keyedId(key: string | null): TmId | null {
  return key === null ? null : key.startsWith('#') ? Number(key.slice(1)) : key.startsWith('$') ? key.slice(1) : null;
}

/**
 * Whether two region states are the same: the same kind with the same
 * fields, an error view's by the same error.
 *
 * @param a - One state.
 * @param b - The other.
 * @returns Whether they are.
 */
function sameState(a: TmSearchRegionState | null, b: TmSearchRegionState | null): boolean {
  if (a === null || b === null || a.kind === 'error' || b.kind === 'error') {
    return a === b || (a?.kind === 'error' && b?.kind === 'error' && a.error === b.error && a.entity === b.entity);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The last search page's number, which keeps each page's element ids apart. */
let pages = 0;

/** The keys that only modify another, which leave a pending Enter armed. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);

/** How many rows the first load's skeleton draws. */
const SKELETON_ROWS = 12;

/** How many of the selected ids the page context carries. */
const CONTEXT_SELECTED_IDS = 200;

/** How many rows and columns the page context's visible data carries. */
const VISIBLE_ROWS = 200;
const VISIBLE_COLUMNS = 50;

/** The icons the page, its view toggle and its states name. */
const ICONS = {
  'circle-alert': CircleAlert,
  'columns-3': Columns3,
  inbox: Inbox,
  'layout-grid': LayoutGrid,
  list: List,
  'list-tree': ListTree,
  plus: Plus,
  'refresh-cw': RefreshCw,
  'search-x': SearchX,
  'table-2': Table2,
};

/** The filter panels' chunk, which loads on the first click of a filter button. */
type TmSearchFiltersChunk = typeof import('./tm-search-filters');

/** The arguments of `search.query`, as a JSON Schema. */
const QUERY_PARAMS: TmJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    q: { type: 'string' },
    tab: { type: 'string' },
    filter: { type: 'string' },
    columnFilters: { type: 'object', additionalProperties: { type: 'string' } },
    inactive: { type: 'boolean' },
    custom: { type: 'object', additionalProperties: { type: 'string' } },
    order: { type: 'string' },
    page: { type: 'integer', minimum: 1 },
  },
};

/** The arguments of `search.open`, as a JSON Schema. */
const OPEN_PARAMS: TmJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: { id: { type: ['integer', 'string'] } },
};

/**
 * The component a lazy component's module holds.
 *
 * @param load - The lazy component.
 * @returns The component.
 */
async function componentOf(load: TmLazyComponent): Promise<Type<unknown>> {
  const loaded = await load();
  return typeof loaded === 'function' ? loaded : loaded.default;
}

/**
 * An entity's search page: the title and the toolbar over the grid of its
 * rows, each state of the read in the grid's place, and the pager. The
 * route host renders it for an entity's search route and a drill-through
 * list, with the routed entity's name.
 *
 * @example
 * ```html
 * <tm-search-host entity="gl.Center" />
 * ```
 */
@Component({
  selector: 'tm-search-host',
  imports: [
    NgComponentOutlet,
    RouterLink,
    TmButton,
    TmCounter,
    TmGrid,
    TmGridColumn,
    TmGridDisplayDef,
    TmGridEmptyDef,
    TmGridHeaderAction,
    TmGridHeaderDef,
    TmGridHeaderEndDef,
    TmGridLoadingDef,
    TmGridRowEndHeaderDef,
    TmIcon,
    TmMenu,
    TmMenuTrigger,
    TmPageHeader,
    TmPager,
    TmProgressBar,
    TmSearchStateView,
    TmSearchPageField,
    TmSegment,
    TmSegmented,
    TmSkeleton,
    TmValue,
    ɵTmSearchTabsMenu,
    ɵTmSearchTiles,
    ɵTmSearchTreeGrid,
  ],
  providers: [{ provide: ɵTM_SEARCH_CONTEXT, useFactory: (): TmSearchContext => inject(TmSearchHost).ɵcontext }],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The header: the title and the search field, then Create and the page actions at the toolbar's start, Refresh
         and the pager at its end. -->
    <tm-page-header>
      <h1 tmPageTitle tabindex="-1" [id]="ids.title">{{ title() }}</h1>

      <!-- The tabs, in the form the width fixes: a segmented control from lg, a menu button sized to the widest
           label at sm and md; below sm they sit in the Filters popup. -->
      <!-- Each form's code (the segmented control with the form-field contract it implements, the menu button
           with its menu) loads apart from the route's, right after the first render, over a stand-in of its
           height. -->
      @if (tabsForm() === 'segmented') {
        <span tmPageTitleExtra class="tm-search-host__deferred">
          @defer (on immediate) {
            <tm-segmented data-tm-tabs [ariaLabel]="text.tabs()" [value]="tabKey()" (valueChange)="selectTab($event)">
              @for (tab of tabs(); track tab.key) {
                <tm-segment [value]="tab.key" [label]="tab.label" />
              }
            </tm-segmented>
          } @placeholder {
            <span class="tm-search-host__segmented-placeholder"></span>
          }
        </span>
      }
      @if (tabsForm() === 'menu') {
        <span tmPageTitleExtra class="tm-search-host__deferred">
          @defer (on immediate) {
            <tm-search-tabs-menu [tabs]="tabs()" [tabKey]="tabKey()" [label]="text.tabs()" (tabSelect)="selectTab($event)" />
          } @placeholder {
            <span class="tm-search-host__segmented-placeholder"></span>
          }
        </span>
      }

      <!-- The search field, from the first frame, so the header never shifts. -->
      <tm-search-page-field
        tmPageHeaderEnd
        [driver]="driver"
        [(text)]="fieldText"
        [maxLength]="maxLength()"
        [titleId]="ids.title"
        (searched)="typed($event)"
        (key)="fieldKey($event)"
        (left)="disarm()"
      />

      <!-- The Filters button: an icon below md, labelled from md, with room for a two-digit count; the error tone
           while the filter expression is not valid. -->
      <button
        #filtersButton
        tmButton
        tmPageHeaderEnd
        type="button"
        variant="ghost"
        class="tm-search-host__filters"
        [class.tm-search-host__filters--invalid]="filterInvalid()"
        data-tm-filters
        aria-haspopup="dialog"
        [attr.aria-expanded]="filtersOpen() ? 'true' : 'false'"
        [attr.aria-label]="filtersName()"
        (click)="openFilters(filtersButton, false)"
      >
        <tm-icon [svg]="glyphs.funnel" />
        @if (filtersLabelled()) {
          <span class="tm-search-host__filters-label">{{ text.filters() }}</span>
        }
        <span class="tm-search-host__filters-count">
          <tm-counter [value]="filterCount()" [tone]="filterInvalid() ? 'attention' : 'accent'" />
        </span>
      </button>

      <!-- Create: a link while the user may create, else a button that says why not; icon-only in the narrowest form.
           Each block has one root element, which the header projects by its selector. -->
      @if (createLink(); as action) {
        <a tmButton tmPageToolbar variant="primary" data-tm-create [routerLink]="action.href" [attr.aria-label]="compact() ? action.label : null">
          @if (compact()) {
            <tm-icon [svg]="glyphs.create" />
          } @else {
            {{ action.label }}
          }
        </a>
      }
      @if (createRefused(); as action) {
        <button
          tmButton
          tmPageToolbar
          type="button"
          variant="primary"
          data-tm-create
          [disabledReason]="action.reason"
          [attr.aria-label]="compact() ? action.label : null"
        >
          @if (compact()) {
            <tm-icon [svg]="glyphs.create" />
          } @else {
            {{ action.label }}
          }
        </button>
      }

      <!-- The declaration's primary page actions, after Create. -->
      @for (action of primaryActions(); track action.id) {
        <button tmButton tmPageToolbar type="button" [attr.data-tm-action]="action.id" [pending]="running().has(action.id)" (click)="invoke(action.id)">
          @if (action.icon) {
            <tm-icon [name]="action.icon" />
          }
          {{ action.label }}
        </button>
      }

      <!-- More: the menu page actions; in the narrowest form, every declared one. The menu's code
           loads the first time there are any, so a page with none never downloads it. -->
      <span tmPageToolbar class="tm-search-host__more">
        @defer (when menuActions().length > 0) {
          @if (menuActions().length > 0) {
            <button tmButton type="button" variant="ghost" data-tm-more [tmMenuTriggerFor]="more" [attr.aria-label]="text.moreActions()">
              <tm-icon [svg]="glyphs.more" />
            </button>
          }
          <tm-menu #more [items]="menuActions()" [aria-label]="text.moreActions()" />
        }
      </span>

      <!-- Refresh re-reads the query; the pager ends the toolbar. Neither renders while the first load's
           skeleton shows: the pager's status takes its width only once the total is known, so the end slot
           would widen and move. The empty slot draws no box, and the pair arrives with the first answer in
           its final geometry. Each block has one root element, which the header projects by its selector. -->
      @if (!firstLoad()) {
        <button
          tmButton
          tmPageToolbarEnd
          type="button"
          variant="ghost"
          data-tm-refresh
          [attr.aria-label]="text.refresh()"
          [title]="text.refresh()"
          (click)="invoke('search.refresh')"
        >
          <tm-icon [svg]="glyphs.refresh" />
        </button>
      }
      @if (!firstLoad()) {
        <tm-pager
          tmPageToolbarEnd
          mode="range"
          [page]="paging().page"
          [pageSize]="paging().size"
          [pageSizes]="paging().sizes"
          [sizeLabel]="paging().sizeLabel"
          [maxPage]="paging().maxPage"
          [disabled]="paging().disabled"
          [total]="total()"
          [totalIsLowerBound]="capped()"
          (pageChange)="goTo($event)"
          (pageSizeChange)="setSize($event)"
        />
      }
      <!-- A separator, then the tree entity's Tree/List toggle and the view toggle, with the pager; a declared results
           component has no views. -->
      @if (!firstLoad() && !hatched()) {
        <span tmPageToolbarEnd class="tm-search-host__separator" aria-hidden="true"></span>
      }
      @if (!firstLoad() && !hatched() && treeEntity()) {
        <span tmPageToolbarEnd class="tm-search-host__deferred">
          @defer (on immediate) {
            <tm-segmented data-tm-list labels="xl" [ariaLabel]="text.treeOrList()" [value]="listChoice()" (valueChange)="setList($event)">
              <tm-segment value="tree" icon="list-tree" [label]="text.tree()" />
              <tm-segment value="list" icon="list" [label]="text.list()" />
            </tm-segmented>
          } @placeholder {
            <!-- The toggle's stand-in in its exact geometry, as the view toggle's. -->
            <span class="tm-search-view-standin" [attr.data-size]="viewSize()" aria-hidden="true">
              <span>
                <span>{{ text.tree() }}</span>
                <span>{{ text.list() }}</span>
              </span>
            </span>
          }
        </span>
      }
      @if (!firstLoad() && !hatched()) {
        <span tmPageToolbarEnd class="tm-search-host__deferred">
          @defer (on immediate) {
            <tm-segmented data-tm-view labels="xl" [ariaLabel]="text.view()" [value]="view()" (valueChange)="setView($event)">
              <tm-segment value="grid" icon="table-2" [label]="text.viewGrid()" />
              <tm-segment value="tiles" icon="layout-grid" [label]="text.viewTiles()" />
            </tm-segmented>
          } @placeholder {
            <!-- The toggle's stand-in in its exact geometry, from the global styles: the track, two segments that
                 draw an icon's box each, and their labels under the toggle's own container rule; so the swap moves
                 nothing. -->
            <span class="tm-search-view-standin" [attr.data-size]="viewSize()" aria-hidden="true">
              <span>
                <span>{{ text.viewGrid() }}</span>
                <span>{{ text.viewTiles() }}</span>
              </span>
            </span>
          }
        </span>
      }
    </tm-page-header>

    <!-- A tree too large to load at once shows as a list this visit, and says so above the rows. -->
    @if (treeNotice()) {
      <p class="tm-search-host__notice" data-tm-tree-notice role="status">{{ text.treeTooLarge() }}</p>
    }

    <!-- The results region: busy while a read runs, the progress bar over the rows it keeps while the result is
         stale, so it never blinks between keys. -->
    <div
      class="tm-search-host__region"
      [id]="ids.region"
      [attr.aria-busy]="loading() ? 'true' : null"
      (pointerover)="hover($event)"
      (click)="followed($event)"
      (auxclick)="followed($event)"
    >
      <tm-progress-bar class="tm-search-host__progress" [active]="stale() || (hatched() && body() === null)" [label]="text.loading()" />

      @if (hatched()) {
        <!-- The declaration's own results component, which reads the page through its context. -->
        @if (body(); as component) {
          <ng-container *ngComponentOutlet="component" />
        }
      } @else if (view() === 'tiles') {
        <!-- The tiles, whose code loads the first time the page shows them; skeleton lines until it lands. -->
        @defer (on immediate) {
          <tm-search-tiles
            #tiles
            [setting]="setting()"
            [rows]="rows()"
            [set]="heldSet()"
            [targetOf]="targetFn()"
            [label]="title()"
            [loading]="firstLoad()"
            [selectedIds]="selection()"
            (selectedIdsChange)="selected($event)"
            [(activeRowId)]="highlight"
            (rowActivate)="activate($event)"
            [state]="region()"
            [keys]="keys"
            [editable]="editable"
            [tree]="treeView()"
            (clear)="clear($event)"
            (retry)="retry()"
            (edit)="editFilter()"
          />
        } @placeholder {
          <div class="tm-search-host__tiles-placeholder">
            @for (row of skeletonRows; track row) {
              <tm-skeleton />
            }
          </div>
        }
      } @else if (treeView() !== null) {
        <!-- A tree grid over the same columns and handlers, whose code loads the first time the page shows a tree;
             skeleton lines until it lands. -->
        @defer (on immediate) {
          <tm-search-tree-grid #treeGrid class="tm-search-host__grid" [page]="gridPage" [tree]="treeView()!" />
        } @placeholder {
          <div class="tm-search-host__tiles-placeholder">
            @for (row of skeletonRows; track row) {
              <tm-skeleton />
            }
          </div>
        }
      } @else {
        <tm-grid
          class="tm-search-host__grid"
          [gridId]="gridId()"
          [contentKey]="contentKey()"
          [data]="rows()"
          [rowId]="rowId"
          [loading]="firstLoad()"
          [rowHeaders]="false"
          [rowActivation]="activation()"
          selectable
          [selectedIds]="selection()"
          (selectedIdsChange)="selected($event)"
          [(activeRowId)]="highlight"
          [orderBy]="sort()"
          (orderByChange)="orderBy($event)"
          (rowActivate)="activate($event)"
          [extraMenuItems]="rowMenu()"
        >
          @for (column of gridColumns(); track column.plan.key) {
            <tm-grid-column
              [key]="column.config.key"
              [type]="column.config.type ?? 'text'"
              [header]="column.header()"
              [format]="column.config.format"
              [formatParts]="column.config.formatParts"
              [options]="column.config.options"
              [optionLabel]="column.config.optionLabel"
              [optionValue]="column.config.optionValue"
              [readonly]="true"
              [width]="column.width"
              [align]="column.config.align"
              [minDecimals]="column.config.minDecimals"
              [maxDecimals]="column.config.maxDecimals"
              [sortable]="column.sortable"
            >
              <!-- A user's expression column is headed by its text, as code. -->
              @if (column.expression) {
                <span *tmGridHeader="let header" class="tm-search-host__expression" [title]="header">
                  <span aria-hidden="true">ƒ</span>
                  <bdi dir="ltr">{{ header }}</bdi>
                </span>
              }

              <!-- A column that takes a filter: its button opens the column's filter panel. -->
              @if (column.filterable) {
                <ng-template tmGridHeaderEnd>
                  <button
                    tmGridHeaderAction
                    type="button"
                    data-tm-filter
                    [attr.data-key]="column.plan.key"
                    [active]="filterActive(column.plan.key)"
                    [attr.aria-label]="filterName(column)"
                    (click)="openColumnFilter(column.plan.key, $event)"
                  >
                    <tm-icon [svg]="glyphs.funnel" />
                  </button>
                </ng-template>
              }

              @switch (column.cell) {
                <!-- The display name: the row's link. -->
                @case ('link') {
                  <ng-template tmGridDisplay let-row="row">
                    @if (targetOf(row); as target) {
                      <a class="tm-search-host__link" tabindex="-1" [routerLink]="target" [state]="openState()">{{ cellText(column.plan, row) }}</a>
                    } @else {
                      {{ cellText(column.plan, row) }}
                    }
                  </ng-template>
                }
                <!-- A navigation's link, a thumbnail, a file: the typed value. -->
                @case ('value') {
                  <tm-value *tmGridDisplay="let value; row as row" surface="grid" [property]="column.plan" [value]="row" />
                }
                <!-- The declared cell component, once loaded; its text until then. -->
                @case ('display') {
                  <ng-template tmGridDisplay let-value let-row="row">
                    @if (displayOf(column); as cell) {
                      <ng-container *ngComponentOutlet="cell; inputs: { value, row, column: column.plan }" />
                    } @else {
                      {{ cellText(column.plan, row) }}
                    }
                  </ng-template>
                }
              }
            </tm-grid-column>
          }

          <!-- The Columns button heads the row-end column in every state. -->
          <ng-template tmGridRowEndHeader>
            <button tmGridHeaderAction type="button" data-tm-columns [attr.aria-label]="text.chooseColumns()" [title]="text.chooseColumns()">
              <tm-icon [svg]="glyphs.columns" />
            </button>
          </ng-template>

          <!-- The first load: skeleton rows in the grid's place, under its header. -->
          <div *tmGridLoading class="tm-search-host__skeleton" data-tm-skeleton>
            @for (row of skeletonRows; track row) {
              <div class="tm-search-host__skeleton-row">
                @for (column of gridColumns(); track column.plan.key) {
                  <span class="tm-search-host__skeleton-cell" [style.inline-size.px]="column.width ?? 160">
                    <tm-skeleton />
                  </span>
                }
              </div>
            }
          </div>

          <!-- No rows: the region's state in their place, under the header. -->
          <div *tmGridEmpty class="tm-search-host__state">
            @if (region(); as shown) {
              <tm-search-state
                [state]="shown"
                [speaker]="keys"
                [editable]="editable"
                (clear)="clear($event)"
                (retry)="retry()"
                (edit)="editFilter()"
              />
            }
          </div>
        </tm-grid>
      }
    </div>

    <!-- A search tree's legend: what its grey rows are. -->
    @if (legend()) {
      <p class="tm-search-host__legend" data-tm-tree-legend>{{ text.contextLegend() }}</p>
    }

    <!-- Where the filter panels attach once their chunk loads. -->
    <ng-container #panels />
  `,
  styleUrl: './tm-search-host.css',
})
export class TmSearchHost implements OnInit {
  readonly #injector = inject(Injector);
  readonly #pendingTasks = inject(PendingTasks);
  readonly #destroyRef = inject(DestroyRef);
  readonly #api = inject(TmApi);
  readonly #entities = inject(TmEntities);
  readonly #permissions = inject(TmPermissions);
  readonly #preferences = inject(TmPreferences);
  readonly #l10n = inject(TmLocalization);
  readonly #telemetry = inject(TmTelemetry);
  readonly #names = inject(TmDisplayNames);
  readonly #urls = inject(TmUrls);
  readonly #formats = inject(TmFormats);
  readonly #router = inject(Router);
  readonly #location = inject(Location);
  readonly #route = inject(ActivatedRoute);
  readonly #pageState = inject(TmPageState);

  /** The page's path, such as `/17/customers`. */
  readonly #path =
    '/' +
    this.#route.snapshot.pathFromRoot
      .flatMap((route) => route.url)
      .map((segment) => segment.path)
      .join('/');

  /** The page-state key of this page, which a row it opens finds it by, and the key of its tree's remembered expansion. */
  readonly #from = tmPageStateKey(this.#path);

  // The page's own tenant's URL builders: the app may navigate out of the
  // tenant while the page still shows, and its links keep their tenant. The
  // page routes under a tenant, the first segment of its path.
  readonly #tenantUrls = this.#urls.forTenant(ɵtmRoutedTenant(this.#path)!);

  readonly #document = inject(DOCUMENT);
  readonly #window = this.#document.defaultView;
  readonly #element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly #breakpoints = inject(TmBreakpoints);
  readonly #contexts = inject(TmPageContexts);

  /** The entity's name, such as `gl.Center`. */
  readonly entity: InputSignal<string> = input.required<string>();

  // ---------------------------------------------------------------------------
  // The setting: where the page runs, the entity, the width, the preferences
  // ---------------------------------------------------------------------------

  /** The route's data, read once: the page's mode and its context's template. */
  readonly #data = this.#route.snapshot.data as ɵTmRouteDataInternal;

  /** Where the page runs: a drill-through list on the list route, else the entity's search page. */
  readonly #mode: TmSearchMode = this.#data.ɵentity === 'list' ? 'list' : 'page';

  /** The routed segment, such as `centers` or `sales-invoice-lines`. */
  readonly #segment: string | undefined = this.#route.snapshot.params['segment'] as string | undefined;

  /** The entity's descriptor, rebuilt when the language, the permissions or the settings move. */
  readonly #descriptor = computed<TmEntityDescriptor>(() => this.#entities.get(this.entity()));

  /** The entity's merged declaration, as far as the page reads it. */
  readonly #declared = computed(() => (this.#entities.declaration(this.entity()) ?? {}) as Partial<TmEntityDeclarationInput<string>>);

  /** The declaration members the query model reads. */
  readonly #declaration = computed<TmSearchDeclaration>(() => {
    const { columns, orderBy, tile, filters, tabs } = this.#declared();
    return { columns, orderBy, tile, filters, tabs } as TmSearchDeclaration;
  });

  /** The width class: narrow below `md`. */
  readonly #width = computed<TmSearchWidth>(() => (this.#breakpoints.atLeast('md')() ? 'wide' : 'narrow'));

  /** The entity's three search preferences. */
  readonly #preferenceSignals = computed(() => {
    const entity = this.#descriptor().name;
    return {
      columns: this.#preferences.get(tmSearchColumnsKey(entity)),
      view: this.#preferences.get(tmSearchViewKey(entity)),
      pageSize: this.#preferences.get(tmSearchPageSizeKey(entity)),
    };
  });

  /** The setting the query model reads. */
  readonly #setting = computed<TmSearchSetting>(() => {
    const preferences = this.#preferenceSignals();
    return {
      mode: this.#mode,
      descriptor: this.#descriptor(),
      declaration: this.#declaration(),
      width: this.#width(),
      preferences: { columns: preferences.columns(), view: preferences.view(), pageSize: preferences.pageSize() },
      ...(this.#mode === 'list' && this.#segment !== undefined && { segment: this.#segment }),
      injector: this.#injector,
      urls: this.#tenantUrls,
    };
  });

  // ---------------------------------------------------------------------------
  // The query state, its canonical URL, its plan and its request
  // ---------------------------------------------------------------------------

  /**
   * How the page opened: the query state resolved from the address and this
   * page's snapshot in the tab's page state, as the router's last
   * navigation came here (Back and Forward skip the snapshot's query unless
   * it supersedes the address's), and the snapshot itself, whose selection
   * and expansion restore whatever the query's source.
   * A picker's advanced search has no page state.
   */
  readonly #opened = linkedSignal<string, TmSearchResolution>({
    source: this.entity,
    computation: () =>
      untracked(() => {
        const navigation = this.#router.currentNavigation() ?? this.#router.lastSuccessfulNavigation();
        const snapshot = this.#mode === 'picker' ? null : (this.#pageState.recall<TmSearchSnapshot>(this.#from) ?? null);
        return tmSearchResolve(this.#setting(), this.#opening(navigation?.trigger === 'popstate' ? 'history' : 'open', snapshot));
      }),
  });

  /** The query state, resolved from the address when the page opens and changed by the page's controls. */
  readonly #state = linkedSignal<TmSearchResolution, TmSearchState>({
    source: this.#opened,
    computation: (opened) => opened.state,
  });

  /** The state's canonical URL: empty in picker mode and for a list's invalid payload. */
  readonly #canonical = computed(() => tmSearchUrl(this.#setting(), this.#state()));

  /**
   * What identifies the state's rows: the canonical URL's path and the
   * canonical query, less the shown columns and the view, which change what
   * shows of the rows but not which rows. Whether a changed column set needs
   * the rows again is the select comparison's to decide.
   */
  readonly #identity = computed(() => {
    const state = this.#state();
    return rowsIdentity(this.#canonical(), state.query, state.listFilter ?? null);
  });

  /** The shown columns, by identity: a change of anything else keeps them. */
  readonly #columns = computed(() => this.#state().columns);

  /** The refresh generation, which Refresh, Try again and a reconnect bump. */
  readonly #generation = signal(0);

  /**
   * The select plan, built once per change of the columns, and again when
   * the descriptor rebuilds; nothing else in the state or the setting
   * builds it. It is built quietly: the host reports its drops once each.
   */
  readonly #plan = computed<TmSelectPlan>(() => {
    const columns = this.#columns();
    const setting = { ...untracked(this.#setting), descriptor: this.#descriptor(), declaration: this.#declaration() };
    return tmSearchPlan(tmSearchQuiet(setting), { ...untracked(this.#state), columns });
  });

  /**
   * The rows request; `null` for a list whose payload is not valid, which
   * reads nothing. A browse tree's names the remembered expansion's parents
   * as they stand when the request is built, so a refresh reads them again;
   * a rebuilt request that names other parents reads nothing.
   */
  readonly #request = computed<TmSearchRequest | null>(() => {
    const state = this.#state();
    this.#generation();
    return state.payloadInvalid ? null : tmSearchRequest(this.#setting(), state, this.#plan(), { expanded: untracked(() => this.#remembered()) });
  });

  // ---------------------------------------------------------------------------
  // The read: its key, its resource and what the host holds of it
  // ---------------------------------------------------------------------------

  /** The anchor or the return a restore applied: its key, which reads nothing, and the result that answers it. */
  readonly #prefilled = signal<TmSearchPrefilled | null>(null);

  /** What started the next read, for its timing. */
  #source: TmSearchReadSource = 'load';

  /** The return the page opened with, which the first result holds; nothing until the page initializes. */
  #returned: TmSearchReturn = { snapshot: null, result: null, stale: false };

  /**
   * The read's key: a new one for a new identity (another page, or a query
   * that picks other rows) or a new generation, and for a rebuilt request
   * the held one cannot answer (a column whose terms the select gains, a
   * language switch under a text order, a moved permission); otherwise the
   * held key, so a column removal, a view toggle or a scalar order reads
   * nothing.
   */
  readonly #key = linkedSignal<
    { readonly identity: string; readonly cols: string; readonly request: TmSearchRequest | null; readonly generation: number },
    TmSearchReadKey | null
  >({
    source: () => ({
      identity: this.#identity(),
      cols: JSON.stringify(this.#state().query.cols ?? null),
      request: this.#request(),
      generation: this.#generation(),
    }),
    computation: (next, previous) => {
      if (next.request === null) {
        return null;
      }
      // An anchor restore reads its own key again, which the loader answers with the anchor's result and no
      // request, unless the rebuilt request is one the anchor's result cannot answer (spec 0030 §5.2, §5.4).
      const prefilled = untracked(this.#prefilled)?.key;
      if (
        prefilled !== undefined &&
        next.identity === prefilled.canonical &&
        next.cols === prefilled.cols &&
        next.generation === prefilled.generation &&
        !tmSearchRereads(prefilled.request, next.request)
      ) {
        return prefilled;
      }
      const held = previous?.value ?? null;
      const fresh =
        held === null || next.generation !== previous!.source.generation || next.identity !== held.canonical || tmSearchRereads(held.request, next.request);
      if (!fresh) {
        return held;
      }
      // A rebuilt request over the same query re-reads as a refresh does.
      const source = held !== null && next.identity === held.canonical && next.generation === previous!.source.generation ? 'refresh' : this.#source;
      return { canonical: next.identity, cols: next.cols, request: next.request, generation: next.generation, source };
    },
  });

  /** The read, from start to abort. */
  readonly #read = resource({
    params: () => this.#key() ?? undefined,
    loader: ({ params, abortSignal }) => this.#load(params, abortSignal),
  });

  /** The last result and the last failure, held while a new read runs; a return's remembered rows before any read. */
  readonly #held = linkedSignal<TmSearchOutcome | undefined, TmSearchHeld>({
    source: () => this.#read.value(),
    computation: (outcome, previous) => {
      const restored = this.#returned.result;
      const held = previous?.value ?? (restored === null ? NOTHING_HELD : { result: restored, failure: null });
      if (outcome === undefined || (!outcome.ok && outcome.error.kind === 'cancelled')) {
        return held;
      }
      if (outcome.ok) {
        return { result: outcome, failure: null };
      }
      // An offline re-read of the rows on screen keeps them, the banner may lag: the same rows,
      // and columns they can fill. A select that gains a term keeps them only for the same shown
      // columns (a re-granted column, spec 0030 §5.4); an added column would show empty cells
      // that look like real empty values. With the same rows, the request differs from the held
      // one in its select alone, so the re-read rule says whether the select gained a term.
      const result = held.result;
      if (
        outcome.error.kind === 'offline' &&
        result !== null &&
        result.key.canonical === outcome.key.canonical &&
        (result.key.cols === outcome.key.cols || !tmSearchRereads(result.key.request, outcome.key.request))
      ) {
        return { result, failure: outcome };
      }
      return { result: null, failure: outcome };
    },
  });

  /** Whether a read runs: an anchor's or a return's restore, which answers from memory, does not count. */
  protected readonly loading = computed(() => this.#read.isLoading() && this.#key() !== this.#prefilled()?.key);

  /** Each row set's planned rows, built once per set while the plan stays, so a tree's appended children leave its other rows as they were. */
  readonly #rowsOf = computed(() => {
    const plan = this.#plan();
    const cache = new WeakMap<TmQueryRowSet, readonly TmPlanRow[]>();
    return (set: TmQueryRowSet): readonly TmPlanRow[] => {
      let rows = cache.get(set);
      if (rows === undefined) {
        rows = plan.rows(set);
        cache.set(set, rows);
      }
      return rows;
    };
  });

  /**
   * The children a browse tree loaded on expand, which a new result
   * clears: the result's own parents count as loaded, so a listed parent
   * that got no children back is a leaf.
   */
  readonly #appended = linkedSignal<TmSearchResult | null, TmSearchAppended>({
    source: () => this.#held().result,
    computation: (result) => {
      const parents = result?.key.request.tree === 'browse' ? result.key.request.body['parentIds'] : undefined;
      return { sets: [], loaded: new Set(Array.isArray(parents) ? (parents as TmId[]) : []) };
    },
  });

  /**
   * The rows on screen, read through the current plan: a list's rows; a
   * browse tree's roots and loaded children, each kept only under a kept
   * parent; a search tree's matches, then their ancestors that did not
   * match as context rows. Their wire cells line up with them for the tiles.
   */
  readonly #shown = computed<TmSearchShown>(() => {
    const result = this.#held().result;
    if (result === null) {
      return NOTHING_SHOWN;
    }
    const rowsOf = this.#rowsOf();
    const form = result.key.request.tree;
    if (form === null) {
      const rows = rowsOf(result.set);
      return { form, rows, matches: rows, context: NO_IDS, set: result.set };
    }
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
    const tree = matches === null ? { rows: tmSearchPrune(all), context: NO_IDS } : tmSearchTreeRows(matches, result.ancestors === null ? [] : rowsOf(result.ancestors));
    const set = { columns: result.set.columns, rows: tree.rows.map((row) => cells.get(row)!) };
    return { form, rows: tree.rows, matches: matches ?? tree.rows, context: tree.context, set };
  });

  /** The rows on screen. */
  readonly #rows = computed<readonly TmPlanRow[]>(() => this.#shown().rows);

  /** The rows the query matched: a search tree's context rows left out. */
  readonly #matches = computed<readonly TmPlanRow[]>(() => this.#shown().matches);

  /** The rows on screen, by id. */
  readonly #byId = computed(() => new Map(this.#rows().map((row) => [row.id, row])));

  /** The ancestors of a search tree's matches. */
  readonly #ancestors = computed<readonly TmPlanRow[]>(() => {
    const ancestors = this.#held().result?.ancestors;
    return ancestors ? this.#rowsOf()(ancestors) : [];
  });

  /** The total, `null` while unknown: a browse tree's is its rows on screen, children loaded on expand included. */
  readonly #total = computed(() => (this.#shown().form === 'browse' ? this.#rows().length : (this.#held().result?.total ?? null)));

  /** Whether the total is a lower bound. */
  readonly #capped = computed(() => this.#held().result?.capped ?? false);

  /** The read's state, as the context and the page context publish it. */
  readonly #status = computed<'loading' | 'ready' | 'error'>(() => {
    if (this.#state().payloadInvalid) {
      return 'error';
    }
    if (this.loading()) {
      return 'loading';
    }
    return this.#held().failure === null ? 'ready' : 'error';
  });

  /** The error the last read failed with. */
  readonly #error = computed(() => this.#held().failure?.error ?? null);

  // ---------------------------------------------------------------------------
  // The tree: its form, its expansion and its memory, its children's loads
  // ---------------------------------------------------------------------------

  /** The remembered expansion of this page's tree, once read; `null` before the first read, and in picker mode, which remembers none. */
  #memory: Signal<ReadonlySet<TmId>> | null = null;

  /** A picker's own expansion, which its next browse read names, since a picker remembers none. */
  #pickerExpansion: ReadonlySet<TmId> = NO_IDS;

  /** The expansion a return restores to the first browse tree that lands; `null` once taken, or for none. */
  #returnedExpansion: readonly TmId[] | null = null;

  /** Aborts the children's loads in flight when the page goes. */
  readonly #loads = new AbortController();

  /**
   * The tree the rows show as: the held result's form, else, while no
   * result is held, the request's, so a tree's first load and its states
   * show in the tree's place.
   */
  readonly #form = computed<'browse' | 'search' | null>(() => {
    const result = this.#held().result;
    return result !== null ? result.key.request.tree : (this.#request()?.tree ?? null);
  });

  /**
   * The expanded rows: in a search tree, every present parent; in a browse
   * tree, the return's expansion the first time one lands, else the user's
   * expansion of the same rows kept across a re-read, else the remembered
   * expansion, read as the result lands.
   */
  readonly #expanded = linkedSignal<TmSearchResult | null, ReadonlySet<TmId>>({
    source: () => this.#held().result,
    computation: (result, previous) => {
      const form = result?.key.request.tree ?? null;
      if (result === null || form === null) {
        return previous?.value ?? NO_IDS;
      }
      if (form === 'search') {
        return untracked(() => tmSearchParents([...this.#rowsOf()(result.set), ...(result.ancestors === null ? [] : this.#rowsOf()(result.ancestors))]));
      }
      const returned = this.#returnedExpansion;
      if (returned !== null) {
        this.#returnedExpansion = null;
        return new Set(returned);
      }
      if (previous !== undefined && previous.source?.key.request.tree === 'browse' && previous.source.key.canonical === result.key.canonical) {
        return previous.value;
      }
      return new Set(untracked(() => this.#remembered()));
    },
  });

  /** Which browse rows may load children on expand: by their subtree counts, until their children are loaded. */
  readonly #hasChildren = computed(() => {
    const result = this.#held().result;
    const loaded = this.#appended().loaded;
    const activeOnly = tmSearchIsActivatable(this.#descriptor()) && result?.key.request.body['includeInactive'] !== true;
    return (row: TmPlanRow): boolean => tmSearchHasChildren(row, loaded, activeOnly);
  });

  /** The tree the views bind; `null` while the rows show as a list. */
  protected readonly treeView = computed<ɵTmSearchTreeView | null>(() => {
    const form = this.#form();
    if (form === null) {
      return null;
    }
    const context = this.#shown().context;
    return {
      form,
      parentId: tmSearchParentOf,
      hasChildren: form === 'browse' ? this.#hasChildren() : undefined,
      loadChildren: form === 'browse' ? this.#loadChildren : undefined,
      expanded: this.#expanded,
      expand: (ids) => this.#expand(ids as ReadonlySet<TmId>),
      context: (row) => context.has(row.id),
    };
  });

  /** The ids of the rows on screen in the order they show: a tree's visible rows, depth first through the expanded ones. */
  readonly #visibleIds = computed<readonly TmId[]>(() => {
    const shown = this.#shown();
    return shown.form === null ? shown.rows.map((row) => row.id) : tmSearchVisibleIds(shown.rows, this.#expanded());
  });

  /** Whether a tree too large to load at once shows as a list this visit, which a notice says. */
  readonly #fallback = signal(false);

  /** Whether the notice of a tree too large to load at once shows: while the fallback's list does. */
  protected readonly treeNotice = computed(() => this.#fallback() && this.#state().query.list === true);

  /** Whether a search tree's legend shows: while context rows do. */
  protected readonly legend = computed(() => this.#shown().context.size > 0);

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
    const result = untracked(this.#held).result;
    if (result === null || result.key.request.tree !== 'browse' || rows.length === 0) {
      return;
    }
    const started = performance.now();
    const descriptor = untracked(this.#descriptor);
    const ids = rows.map((row) => row.id);
    const { route, body } = result.key.request;
    const sets: TmQueryRowSet[] = [];
    try {
      for (let at = 0; at < ids.length; at += Math.max(1, descriptor.limits.maxIds)) {
        const parentIds = ids.slice(at, at + Math.max(1, descriptor.limits.maxIds));
        const wire = await this.#api.read<TmSearchWire>(route, { ...body, parentIds, includeRoots: false }, { signal: this.#loads.signal });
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
    if (untracked(this.#held).result === result) {
      this.#appended.update(({ sets: before, loaded }) => ({ sets: [...before, ...sets], loaded: new Set([...loaded, ...ids]) }));
    }
  };

  // ---------------------------------------------------------------------------
  // The selection, the highlight and the targets
  // ---------------------------------------------------------------------------

  /** The selected rows' ids, across pages. */
  protected readonly selection = signal<ReadonlySet<TmId>>(new Set());

  /** The highlighted row's id. */
  protected readonly highlight: WritableSignal<TmId | null> = signal<TmId | null>(null);

  /** The target of a row: its declared link, else its details page while the user may open it; `null` for none. */
  readonly #targetOf = computed(() => {
    const entity = this.#descriptor().name;
    const rowLink = this.#declared().rowLink;
    const details = this.#permissions.allows(entity, 'details')();
    const cache = new WeakMap<TmPlanRow, string | null>();
    return (row: TmPlanRow): string | null => {
      let target = cache.get(row);
      if (target === undefined) {
        // A declared link runs in the host's injection context, so it may inject the URLs.
        target = rowLink
          ? untracked(() => runInInjectionContext(this.#injector, () => rowLink(row)))
          : details
            ? this.#tenantUrls.details(entity, row.id)
            : null;
        cache.set(row, target);
      }
      return target;
    };
  });

  /** Whether rows open: a declared link, or the details page the user may open. */
  protected readonly activation = computed(() =>
    this.#mode !== 'picker' && (this.#declared().rowLink !== undefined || this.#permissions.allows(this.#descriptor().name, 'details')()) ? 'row' : 'none',
  );

  // ---------------------------------------------------------------------------
  // The search field: its text, the stale rule, the driver, the pending open and the anchor
  // ---------------------------------------------------------------------------

  /**
   * The field's text as typed; the query's `q` is its stripped, trimmed form.
   * It starts from the query's text and follows the query only when the text
   * changes from elsewhere (an address, Clear search, a page action), so the
   * user's own spaces and keys in flight are never overwritten.
   */
  protected readonly fieldText = linkedSignal<string, string>({
    source: this.entity,
    computation: () => untracked(this.#state).query.q ?? '',
  });

  /** The field's `maxlength`: the entity's longest search; none while the limits are unknown. */
  protected readonly maxLength = computed(() => this.#descriptor().limits.maxSearchLength || null);

  /** The text the result on screen (or the failure in its place) answers; `null` before any read lands. */
  readonly #answered = computed(() => {
    const held = this.#held();
    const key = (held.result ?? held.failure)?.key;
    return key === undefined ? null : String(key.request.body['search'] ?? '');
  });

  /**
   * Whether the result on screen is stale: a read runs, or the field's text,
   * stripped and trimmed as the query carries it, differs from the text the
   * result answers. The progress bar shows while it is, so it never blinks
   * between keys.
   */
  protected readonly stale = computed(() => {
    if (this.loading()) {
      return true;
    }
    const answered = this.#answered();
    return answered !== null && this.#fieldQuery() !== answered;
  });

  /** The field's text as the query would carry it. */
  readonly #fieldQuery = computed(() => tmSearchText(this.fieldText(), this.#descriptor().limits.maxSearchLength));

  /** The field. */
  private readonly field = viewChild(TmSearchPageField);

  /** The grid, while the page shows one. */
  private readonly grid = viewChild(TmGrid);

  /** The tree grid's view, while the page shows a tree and its chunk has landed. */
  private readonly treeGrid = viewChild<ɵTmSearchTreeGrid>('treeGrid');

  /** The grid or the tree grid on screen. */
  readonly #table = computed(() => this.grid() ?? this.treeGrid()?.grid());

  /** The tiles view, while the page shows it and its chunk has landed. */
  private readonly tilesView = viewChild<ɵTmSearchTiles>('tiles');

  /** The rows' view the field drives: the tiles while they show, else the grid or the tree grid. */
  readonly #rowsView = computed<TmGridDriverTarget | undefined>(() => (this.view() === 'tiles' ? this.tilesView()?.tiles() : this.#table()));

  /**
   * What the field drives: the grid's or the tiles' highlight, every member
   * forwarded, and Enter's open wrapped with the stale rule, so Enter always
   * acts on the result for the text in the field.
   */
  protected readonly driver: TmGridDriverTarget = {
    activeRowId: computed(() => this.#rowsView()?.activeRowId() ?? null),
    controlsId: computed(() => this.#rowsView()?.controlsId() ?? this.ids.region),
    activeDescendantId: computed(() => this.#rowsView()?.activeDescendantId() ?? null),
    pageStep: computed(() => this.#rowsView()?.pageStep() ?? 1),
    moveActiveRow: (by) => this.#rowsView()?.moveActiveRow(by),
    activateRow: (rowId, options) => this.#enter(rowId, options?.newTab === true),
  };

  /** The Enter waiting for the result for the field's text; `null` while none is armed. */
  #pending: TmSearchPending | null = null;

  /** The anchor of the current run of text changes; `null` between runs. */
  #anchor: TmSearchAnchor | null = null;

  /** The tiles' offset an anchor restore applies once its rows land; `null` for none. */
  #restoreScroll: number | null = null;

  /** The tiles' offset to apply once the tiles show the restored rows; `null` for none. */
  readonly #scrollPending = signal<number | null>(null);

  /**
   * The identity of the rows an anchor restore or a return put back, until
   * their outcome lands and settles: that result seeds no highlight, whether
   * it came from memory or from a re-read.
   */
  #restoring: string | null = null;

  /** The row the user last opened from this page, which a return highlights; `null` for none. */
  #lastOpened: TmId | null = null;

  /** The results read from the server, as against restored from memory. */
  readonly #fetched = new WeakSet<TmSearchResult>();

  /** The page's keys: type-to-search, and the pause the live region waits for. */
  protected readonly keys = new TmSearchKeys();

  /** The ids the header and the field name each other by. */
  protected readonly ids = ((page) => ({ title: `tm-search-title-${page}`, region: `tm-search-region-${page}` }))(++pages);

  /**
   * The row context menu's own items, after the grid's copy items: they open
   * or copy the target of the row the menu was opened on, and a menu opened
   * on a header, on the row-end cell or with no rows offers neither.
   */
  protected readonly rowMenu = computed<readonly TmMenuItem[]>(() => {
    // The grid's row ids are the rows' own, as the grid's `rowId` reads them.
    const id = (this.#table()?.menuRowId() ?? null) as TmId | null;
    return this.activation() === 'none' || id === null
      ? []
      : [
          { id: 'search.open-in-new-tab', label: this.text.openInNewTab(), icon: this.glyphs.newTab, action: () => void this.#open(id, true) },
          { id: 'search.copy-link', label: this.text.copyLink(), icon: this.glyphs.link, action: () => this.#copyLink(id) },
        ];
  });

  // ---------------------------------------------------------------------------
  // The view: the title, the toolbar, the grid's binding, the region's state
  // ---------------------------------------------------------------------------

  /** The page's title: the entity's plural label. */
  protected readonly title = computed(() => this.#entities.label(this.entity(), true)());

  /** The grid's identity, so the widths survive navigation and a picker never shares a page's. */
  protected readonly gridId = computed(() => `${this.#mode === 'list' ? 'list' : 'search'}.${this.#descriptor().name}`);

  /** The grid's content key: the identity of the rows on screen, which changes when another result lands. */
  protected readonly contentKey = computed(() => this.#held().result?.key.canonical ?? '');

  /** The rows the grid binds: none while a failure or a first load shows. */
  protected readonly rows = this.#rows;

  /** A row's id. */
  protected readonly rowId = (row: TmPlanRow): TmId => row.id;

  /** Whether the toolbar takes its narrowest form, below `sm`. */
  protected readonly compact = computed(() => !this.#breakpoints.atLeast('sm')());

  /** The skeleton rows of a first load. */
  protected readonly skeletonRows = Array.from({ length: SKELETON_ROWS }, (_, index) => index);

  /** The columns as the grid binds them. */
  protected readonly gridColumns = computed<readonly TmSearchGridColumn[]>(() => {
    const plan = this.#plan();
    const descriptor = this.#descriptor();
    const { displayName } = descriptor;
    const names = new Set([displayName.source, ...(displayName.prefix === undefined ? [] : [displayName.prefix])].map((key) => key.toLowerCase()));
    let linked = false;
    return plan.columns.map((column) => {
      const config = tmGridColumnFor(column, { injector: this.#injector, rows: 'plan' });
      const input = typeof column.input === 'object' ? column.input : null;
      const display = input !== null && 'display' in input && input.display !== undefined ? input.display : null;
      const expression = tmSearchIsExpression(column.input) && column.input.labelKey === TM_SEARCH_EXPRESSION_LABEL;
      // The first shown column of the display name is the row's link.
      const link = !linked && names.has(column.key.toLowerCase()) && column.kind !== 'expression';
      linked ||= link;
      const zone = this.#formats.zoneSuffix(column);
      return {
        plan: column,
        config,
        header: computed(() => (expression ? column.key : column.label()) + zone()),
        expression,
        width: (input !== null && 'width' in input ? input.width : undefined) ?? config.width,
        sortable: column.kind !== 'expression' && config.sortable === true,
        cell: display !== null ? 'display' : link ? 'link' : column.kind === 'navigation' || column.kind === 'image' || column.kind === 'file' ? 'value' : 'static',
        display,
        filterable: tmSearchFilterable(descriptor, column),
      };
    });
  });

  /** The loaded display components, by loader. */
  readonly #cells = signal<ReadonlyMap<TmLazyComponent, Type<unknown>>>(new Map());

  /** The display components being loaded. */
  readonly #loadingCells = new Set<TmLazyComponent>();

  /** Whether the declaration names a component that replaces the results region. */
  protected readonly hatched = computed(() => this.#declared().search !== undefined);

  /** How the rows show: the query's view, else the width's default. */
  protected readonly view = computed<TmSearchView>(() => tmSearchEffective(this.#setting(), this.#state().query).view);

  /** The setting, for the tiles' layout. */
  protected readonly setting = this.#setting;

  /** A row's target, for the tiles' title links. */
  protected readonly targetFn = this.#targetOf;

  /** The wire cells of the rows on screen, in their order, which name the tiles. */
  protected readonly heldSet = computed(() => this.#shown().set);

  /** Whether the invalid filter's and the calculation's states offer Edit filter: every mode but a drill-through list, which has no filter expression. */
  protected readonly editable = this.#mode !== 'list';

  /** The declared tabs, each with its label in the active language. */
  protected readonly tabs = computed<readonly TmSearchTabView[]>(() =>
    (this.#declaration().tabs ?? []).map((tab) => ({ key: tab.key, label: this.#l10n.ɵtext(tab.labelKey)() })),
  );

  /** The shown tab's key; `null` when none is declared. */
  protected readonly tabKey = computed(() => tmSearchEffective(this.#setting(), this.#state().query).tab?.key ?? null);

  /** The tabs' form, fixed by the width: in the Filters popup below `sm`, a menu button at `sm` and `md`, a segmented control from `lg`. */
  protected readonly tabsForm = computed<'popup' | 'menu' | 'segmented' | null>(() => {
    if (this.tabs().length === 0) {
      return null;
    }
    return !this.#breakpoints.atLeast('sm')() ? 'popup' : !this.#breakpoints.atLeast('lg')() ? 'menu' : 'segmented';
  });

  /** The view toggle's size, by the controls' own rule, which its stand-in takes. */
  protected readonly viewSize = ɵtmControlSize(signal(undefined));

  /** Whether the toolbar offers the Tree/List toggle: a tree entity's page with its own views. */
  protected readonly treeEntity = computed(() => tmSearchIsTree(this.#descriptor()) && !this.hatched());

  /** The Tree/List toggle's value. */
  protected readonly listChoice = computed(() => (tmSearchEffective(this.#setting(), this.#state().query).tree ? 'tree' : 'list'));

  /** The Filters button. */
  private readonly filtersButton = viewChild.required<ElementRef<HTMLButtonElement>>('filtersButton');

  /** Where the filter panels attach. */
  private readonly panelsSlot = viewChild.required('panels', { read: ViewContainerRef });

  /** The filter panels, once their chunk has loaded. */
  readonly #panels = signal<ɵTmSearchFilterPanelsApi | null>(null);

  /** What the filter button pressed last does once the panels' chunk lands; `null` while no chunk is loading. */
  #pendingPress: ((panels: ɵTmSearchFilterPanelsApi) => void) | null = null;

  /** Whether the Filters popup is open. */
  protected readonly filtersOpen = computed(() => this.#panels()?.filtersOpen() ?? false);

  /** Whether the Filters button shows its label: from `md` up. */
  protected readonly filtersLabelled = computed(() => this.#breakpoints.atLeast('md')());

  /** How many filters the query applies, as the Filters button counts them. */
  protected readonly filterCount = computed(() => tmSearchFilterCount(this.#setting(), this.#state().query, this.tabsForm() === 'popup'));

  /** Whether the filter expression is not valid: the held failure is the invalid filter's. */
  protected readonly filterInvalid = computed(() => this.region()?.kind === 'invalid-filter');

  /** The Filters button's name: "Filters" with the count, and whether the expression is not valid. */
  protected readonly filtersName = computed(() => {
    const name = this.#l10n.ɵtext('tm.search.filtersName', { count: this.filterCount() })();
    return this.filterInvalid() ? this.#l10n.ɵtext('tm.search.filtersInvalid', { name })() : name;
  });

  /** What the filter panels read of the page and how they change its query. */
  readonly #filtersPage: ɵTmSearchFiltersPage = {
    setting: this.#setting,
    columns: computed(() => this.#plan().columns),
    query: computed(() => this.#state().query),
    drawer: computed(() => !this.#breakpoints.atLeast('sm')()),
    tabs: computed(() => (this.tabsForm() === 'popup' ? this.tabs() : [])),
    update: (patch) => this.#update(patch),
  };

  /** The declaration's results component, once loaded. */
  protected readonly body = signal<Type<unknown> | null>(null);

  /** The grid's order: the order column's, while it shows. */
  protected readonly sort = computed<TmGridSort | null>(() => {
    const order = this.#state().query.order;
    if (order === undefined) {
      return null;
    }
    const desc = order.endsWith(':desc');
    const key = desc ? order.slice(0, -5) : order;
    return this.#plan().columns.some((column) => column.key === key) ? { key, direction: desc ? 'desc' : 'asc' } : null;
  });

  /** The paging: the page, the size, the sizes offered, the last page and whether the pager pages. */
  protected readonly paging = computed(() => {
    const setting = this.#setting();
    const effective = tmSearchEffective(setting, this.#state().query);
    const browse = this.#request()?.tree === 'browse';
    const total = this.#total();
    return {
      page: browse ? 1 : effective.page,
      size: browse ? Math.max(1, total ?? 1) : effective.size,
      // The page size shows from `md` up, its long label from `xl` up.
      sizes: browse || !this.#breakpoints.atLeast('md')() ? [] : tmSearchPageSizes(setting.descriptor),
      sizeLabel: this.#breakpoints.atLeast('xl')() ? ('long' as const) : ('short' as const),
      maxPage: tmSearchMaxPage(setting.descriptor, effective.size),
      disabled: browse,
    };
  });

  /** The total the pager shows. */
  protected readonly total = this.#total;

  /** Whether the pager's total is a lower bound. */
  protected readonly capped = this.#capped;

  /**
   * The region's state in place of rows; `null` while rows show, or the first
   * load's skeleton does. It is the held answer's: built from the query that
   * answer was read for, not the query being typed, so it stays as it is,
   * marked busy, until the next answer lands, and an equal state is not a
   * change.
   */
  protected readonly region = computed<TmSearchRegionState | null>(
    () => {
      if (this.#state().payloadInvalid) {
        return { kind: 'invalid-link' };
      }
      const held = this.#held();
      if (held.result !== null) {
        // A page past the end shows nothing while the last page with rows loads.
        return held.result.set.rows.length > 0 || tmSearchLastPage(held.result) !== null ? null : this.#emptyState(answered(held.result.key));
      }
      // A tree too large to load at once shows nothing while its list loads in its place.
      if (held.failure?.error.kind === 'limit' && held.failure.key.request.tree === 'browse') {
        return null;
      }
      return held.failure === null ? null : this.#failureState(held.failure);
    },
    { equal: sameState },
  );

  /** Whether the first load's skeleton shows: a read runs with no rows and no state held. */
  protected readonly firstLoad = computed(() => this.loading() && this.#held().result === null && this.region() === null);

  /** The Create control: its URL, label and disabled reason; `null` when the entity cannot create from this page. */
  protected readonly create = computed(() => {
    const entity = this.#descriptor().name;
    const summary = this.#entities.summary(entity);
    if (this.#mode !== 'page' || summary === undefined || !summary.operations.includes('save') || !this.#entities.ɵhasDetailsPage(summary)) {
      return null;
    }
    return {
      href: this.#tenantUrls.create(entity),
      label: this.#l10n.ɵtext(summary.newLabelKey)(),
      reason: this.#permissions.disabledReason(entity, 'save')(),
    };
  });

  /** The router state a row opens with: this page's state key and the shown page, for the details page's stepping. */
  protected readonly openState = computed(() => ({ tmFrom: this.#from, tmPage: this.#state().query.page ?? 1 }));

  /** Create as a link, while the user may create. */
  protected readonly createLink = computed(() => {
    const action = this.create();
    return action !== null && action.reason === null ? action : null;
  });

  /** Create as a disabled button that says why, while the user may not create. */
  protected readonly createRefused = computed(() => {
    const action = this.create();
    return action !== null && action.reason !== null ? { label: action.label, reason: action.reason } : null;
  });

  /** The declared page actions the toolbar shows: not over the selection, and permitted. */
  readonly #declaredActions = computed(() =>
    (this.#declared().pageActions ?? []).filter(
      (action) => action.selection !== true && (action.requires === undefined || this.#permissions.can(action.requires[0], action.requires[1])()),
    ),
  );

  /** The declared `primary` page actions, as buttons after Create; in the narrowest form, none. */
  protected readonly primaryActions = computed(() =>
    this.compact()
      ? []
      : this.#declaredActions()
          .filter((action) => (action.group ?? 'primary') === 'primary')
          .map((action) => ({ id: action.id, icon: action.icon, label: this.#l10n.ɵtext(action.labelKey)() })),
  );

  /** The More menu's items: the `menu` page actions, and in the narrowest form every declared one. */
  protected readonly menuActions = computed<readonly TmMenuItem[]>(() => {
    const running = this.#actions.running();
    return this.#declaredActions()
      .filter((action) => this.compact() || action.group === 'menu')
      .map((action) => ({
        id: action.id,
        label: this.#l10n.ɵtext(action.labelKey)(),
        ...(action.icon !== undefined && { icon: action.icon }),
        disabled: running.has(action.id),
        action: () => void this.invoke(action.id),
      }));
  });

  /** The ids of the page actions running, which their buttons show busy. */
  protected readonly running: Signal<ReadonlySet<string>>;

  /** The glyphs of the field, the toolbar, the grid and the row menu; the new-tab arrow points along the reading direction. */
  protected readonly glyphs = {
    refresh: RefreshCw,
    create: Plus,
    columns: Columns3,
    funnel: Funnel,
    more: Ellipsis,
    newTab: { node: ExternalLink, mirrorInRtl: true },
    link: Link,
  };

  /** The field's, the toolbar's, the grid's and the row menu's labels. */
  protected readonly text = {
    refresh: this.#l10n.ɵtext('tm.search.refresh'),
    more: this.#l10n.ɵtext('tm.search.more'),
    moreActions: this.#l10n.ɵtext('tm.search.moreActions'),
    chooseColumns: this.#l10n.ɵtext('tm.search.chooseColumns'),
    loading: this.#l10n.ɵtext('tm.search.loading'),
    openInNewTab: this.#l10n.ɵtext('tm.search.openInNewTab'),
    copyLink: this.#l10n.ɵtext('tm.search.copyLink'),
    tabs: this.#l10n.ɵtext('tm.search.tabs'),
    view: this.#l10n.ɵtext('tm.search.view'),
    viewGrid: this.#l10n.ɵtext('tm.search.viewGrid'),
    viewTiles: this.#l10n.ɵtext('tm.search.viewTiles'),
    filters: this.#l10n.ɵtext('tm.search.filters'),
    treeOrList: this.#l10n.ɵtext('tm.search.treeOrList'),
    tree: this.#l10n.ɵtext('tm.search.tree'),
    list: this.#l10n.ɵtext('tm.search.list'),
    treeTooLarge: this.#l10n.ɵtext('tm.search.treeTooLarge'),
    contextLegend: this.#l10n.ɵtext('tm.search.contextLegend'),
  };

  /** The page actions, for the host's own controls. */
  readonly #actions = inject(TmPageActions);

  /** The columns whose drops were reported, and the drops reported for them. */
  #reported: { readonly columns: unknown; readonly drops: Set<string> } = { columns: null, drops: new Set() };

  /** Whether an offline failure has seen the API offline, so a reconnect re-reads it. */
  #awaitingOnline = false;

  // ---------------------------------------------------------------------------
  // The context
  // ---------------------------------------------------------------------------

  /** The page's context, which `injectTmSearch()` returns and the page actions receive. Internal. */
  readonly ɵcontext: TmSearchContext;

  /** The grid's binding, which the tree grid repeats. */
  protected readonly gridPage: ɵTmSearchGridPage;

  /** Creates the host: its strings and icons, the read's side effects, and the address it follows. */
  constructor() {
    this.#l10n.ɵregisterStrings('search', ɵTM_SEARCH_STRINGS_EN);
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }
    this.running = this.#actions.running;

    // --- The context its parts read; its descriptor is the current one, rebuilt on a language switch ---
    const descriptor = this.#descriptor;
    this.ɵcontext = {
      mode: this.#mode,
      get descriptor(): TmEntityDescriptor {
        return descriptor();
      },
      query: computed(() => this.#state().query),
      plan: this.#plan,
      rows: this.#matches,
      ancestors: this.#ancestors,
      total: this.#total,
      totalIsLowerBound: this.#capped,
      status: this.#status,
      error: this.#error,
      selection: this.selection.asReadonly(),
      highlight: this.highlight,
      select: (ids, mode) => this.#select(ids, mode),
      update: (patch) => this.#update(patch),
      refresh: () => this.#refresh(),
      open: (id, options) => void this.#open(id, options?.newTab === true),
      url: (id) => {
        const row = this.#byId().get(id);
        return row === undefined ? null : this.#targetOf()(row);
      },
    };

    // --- The grid's binding, which the tree grid repeats over the same columns and handlers ---
    this.gridPage = {
      gridId: this.gridId,
      contentKey: this.contentKey,
      rows: this.#rows,
      loading: this.firstLoad,
      activation: this.activation,
      selection: this.selection,
      highlight: this.highlight,
      sort: this.sort,
      menu: this.rowMenu,
      columns: this.gridColumns,
      region: this.region,
      keys: this.keys,
      editable: this.editable,
      openState: this.openState,
      skeletonRows: this.skeletonRows,
      chooseColumns: this.text.chooseColumns,
      targetOf: (row) => this.targetOf(row),
      cellText: (column, row) => this.cellText(column, row),
      displayOf: (column) => this.displayOf(column),
      filterActive: (key) => this.filterActive(key),
      filterName: (column) => this.filterName(column),
      openColumnFilter: (key, event) => this.openColumnFilter(key, event),
      select: (ids) => this.selected(ids),
      order: (sort) => this.orderBy(sort),
      activate: (activation) => this.activate(activation),
      clear: (what) => this.clear(what),
      retry: () => this.retry(),
      edit: () => this.editFilter(),
    };

    // --- Each dropped column and extra path reported once per columns ---
    effect(() => {
      const plan = this.#plan();
      const columns = this.#columns();
      untracked(() => this.#reportDrops(plan, columns));
    });

    // --- A column the user may read again returns as the access moves; one no longer readable drops from the plan ---
    // The preference's and the code default's columns are planned again (a
    // URL's columns dropped with the URL), tracking what the user may read.
    effect(() => {
      const state = this.#state();
      if (untracked(() => this.#leaving())) {
        return;
      }
      const setting = tmSearchQuiet({ ...untracked(this.#setting), descriptor: this.#descriptor(), declaration: this.#declaration() });
      const { columns, from } = tmSearchColumnsOf(setting, state.columnsFrom === 'url' ? state.query.cols : undefined);
      const shown = new Set(state.columns.map(columnIdentity));
      if (columns.some((column) => !shown.has(columnIdentity(column)))) {
        untracked(() => {
          // A change of the columns ends the run of text changes.
          this.#dropAnchor();
          this.#state.set({ ...state, query: tmSearchCanonical(setting, { ...state.query, cols: undefined }, columns), columns, columnsFrom: from });
          this.#write(this.#canonical(), 'replace');
        });
      }
    });

    // --- The highlighted row's target preloads, and once a result shows, Create's page too ---
    effect(() => {
      const id = this.highlight();
      const row = id === null ? undefined : this.#byId().get(id);
      if (row !== undefined) {
        untracked(() => this.#preload(row));
      }
    });
    effect(() => {
      const href = this.#held().result === null ? null : (this.createLink()?.href ?? null);
      if (href !== null) {
        untracked(() => this.#urls.preload(href));
      }
    });

    // --- The display components of the shown columns, loaded beside the rows ---
    effect(() => {
      const loaders = this.gridColumns()
        .map((column) => column.display)
        .filter((display) => display !== null);
      untracked(() => loaders.forEach((loader) => this.#loadCell(loader)));
    });

    // --- A width change crossing `md` follows the new class's view ---
    let width = untracked(this.#width);
    effect(() => {
      const next = this.#width();
      if (next !== width) {
        const from = width;
        width = next;
        untracked(() => this.#resize(from));
      }
    });

    // --- A list link with no valid filter reads nothing, so its state is said as it shows ---
    effect(() => {
      const shown = this.region();
      if (shown?.kind === 'invalid-link') {
        untracked(() => this.#speak(tmSearchStateMessage(this.#l10n, shown)!));
      }
    });

    // --- A settled answer is announced; rows kept through an offline re-read say so ---
    let announced: TmSearchHeld = NOTHING_HELD;
    effect(() => {
      const held = this.#held();
      if (held !== announced) {
        const previous = announced;
        announced = held;
        untracked(() => this.#announce(held, previous));
      }
    });

    // --- The offline view re-reads once the API is online again ---
    effect(() => {
      const online = this.#api.online();
      const offline = this.#held().failure?.error.kind === 'offline';
      if (!offline) {
        this.#awaitingOnline = false;
      } else if (!online) {
        this.#awaitingOnline = true;
      } else if (this.#awaitingOnline) {
        this.#awaitingOnline = false;
        untracked(() => this.#refresh());
      }
    });

    // --- A tree too large to load at once shows as a list this visit, says so, and writes no preference (spec 0030
    // §16.2) ---
    effect(() => {
      const failure = this.#held().failure;
      if (failure?.error.kind === 'limit' && failure.key.request.tree === 'browse') {
        untracked(() => {
          this.#fallback.set(true);
          this.#apply({ ...tmSearchUpdate(this.#setting(), this.#state(), { list: true }), preferences: {} }, 'load', 'replace');
          this.#telemetry.event('tm.search.tree-fallback');
        });
      }
    });

    // --- A read the server refused as forbidden or not found leaves no page state, so the next return is a first
    // load (spec 0030 §15.1) ---
    effect(() => {
      const kind = this.#held().failure?.error.kind;
      if ((kind === 'forbidden' || kind === 'not-found') && this.#mode !== 'picker') {
        untracked(() => this.#pageState.forget(this.#from));
      }
    });

    // --- The tiles take back a restored offset once they show the restored rows; the grid restores its own ---
    effect(() => {
      const offset = this.#scrollPending();
      const tiles = this.tilesView();
      if (offset === null) {
        return;
      }
      if (this.view() !== 'tiles') {
        untracked(() => this.#scrollPending.set(null));
      } else if (tiles !== undefined) {
        untracked(() => {
          this.#scrollPending.set(null);
          afterNextRender(() => tiles.scrollTo(offset), { injector: this.#injector });
        });
      }
    });

    // --- A page past the server's window loads the first page instead ---
    effect(() => {
      const failure = this.#held().failure;
      if (failure?.error.kind === 'limit' && failure.key.request.tree !== 'browse' && (untracked(this.#state).query.page ?? 1) > 1) {
        untracked(() => this.#apply(tmSearchUpdate(this.#setting(), this.#state(), { page: undefined }), 'page', 'replace'));
      }
    });

    // --- A page past the end of the rows (rows deleted meanwhile, a stale link) loads the last page with rows ---
    effect(() => {
      const result = this.#held().result;
      const last = result === null ? null : tmSearchLastPage(result);
      if (last !== null) {
        untracked(() => this.#apply(tmSearchUpdate(this.#setting(), this.#state(), { page: last > 1 ? last : undefined }), 'page', 'replace'));
      }
    });

    // --- A result that lands seeds the highlight while focus is in the field; a fresh result settles a pending Enter ---
    let landed: TmSearchResult | null = null;
    effect(() => {
      const held = this.#held();
      const stale = this.stale();
      untracked(() => {
        if (held.result !== landed) {
          landed = held.result;
          this.#seed(held.result);
          this.#scrollBack(held.result);
          // Fresh rows over a stale page state replace it, which clears its mark (spec 0030 §15.2).
          if (held.result !== null && this.#fetched.has(held.result) && this.#mode !== 'picker' && this.#pageState.isStale(this.#from)) {
            this.#remember(false);
          }
        }
        if (!stale) {
          this.#settle(held);
          // The restore's mark ends once its own outcome has landed and settled.
          if ((held.failure ?? held.result)?.key.canonical === this.#restoring) {
            this.#restoring = null;
          }
        }
      });
    });

    // --- A permissions or settings move drops the anchor; a language switch keeps it, and its restore re-reads only
    // when the rebuilt request needs to (spec 0030 §5.2, §5.4) ---
    let language = untracked(this.#l10n.language);
    let descriptor: TmEntityDescriptor | null = null;
    effect(() => {
      const next = this.#descriptor();
      const current = this.#l10n.language();
      untracked(() => {
        // The first run sees no move: a return's restore stays.
        if (descriptor !== null && next !== descriptor && current === language) {
          this.#dropAnchor();
        }
        descriptor = next;
        language = current;
      });
    });

    // --- Back, Forward and a link to this page with another query re-resolve the state; a navigation to another
    // page or through history disarms a pending Enter, while the page's own address writes do not. The navigation
    // that created the page resolved its state already, with the page state ---
    const creating = this.#router.currentNavigation()?.id ?? null;
    this.#router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && (event.navigationTrigger === 'popstate' || tmPageStateKey(event.url) !== this.#from)) {
        this.disarm();
      } else if (event instanceof NavigationEnd && event.id !== creating) {
        this.#follow();
      }
    });

    // --- The page remembers itself as it goes; its children's loads in flight end with it ---
    this.#destroyRef.onDestroy(() => {
      this.#loads.abort();
      this.#remember();
    });

    // TmShortcuts listens on the document from its creation; created first, it sees every key before type-to-search.
    inject(TmShortcuts);
  }

  /**
   * Restores a return to the page from its snapshot, loads the declaration's results component beside the first
   * read, publishes the page's context and its page actions, and replaces the address with the canonical URL when
   * they differ.
   */
  ngOnInit(): void {
    // --- A return: the remembered rows, with no request unless they are stale (the entity input is set by now) ---
    this.#return();

    // --- The declaration's results component, loaded beside the first read (the entity input is set by now) ---
    const search = this.#declared().search;
    if (search !== undefined) {
      componentOf(search).then(
        (component) => this.body.set(component),
        (error: unknown) => this.#telemetry.error(error, { area: 'tm.search' }),
      );
    }

    this.#publish();
    this.#register();
    this.#listen();
    this.#write(this.#canonical(), 'replace');
  }

  // ---------------------------------------------------------------------------
  // The template's handlers
  // ---------------------------------------------------------------------------

  /**
   * A grid column's display component, once loaded.
   *
   * @param column - The column.
   * @returns The component, or `null` while it loads or when it failed.
   */
  protected displayOf(column: TmSearchGridColumn): Type<unknown> | null {
    return column.display === null ? null : (this.#cells().get(column.display) ?? null);
  }

  /**
   * A row's target, for its link.
   *
   * @param row - The row, as the grid passes it.
   * @returns The URL, or `null`.
   */
  protected targetOf(row: unknown): string | null {
    return this.#targetOf()(row as TmPlanRow);
  }

  /**
   * Preloads the target of the row under the pointer, once per route.
   *
   * @param event - The pointer event.
   */
  protected hover(event: PointerEvent): void {
    const id = event.target instanceof Element ? this.#rowIdAt(event.target) : null;
    const row = id === null ? undefined : this.#byId().get(id);
    if (row !== undefined) {
      this.#preload(row);
    }
  }

  /**
   * The id of the row an element sits in: a grid row's by the key the grid
   * stamps on it, a tile's by its place among the tiles shown, which are
   * the rows in the order they show.
   *
   * @param element - The element.
   * @returns The id, or `null` outside a row.
   */
  #rowIdAt(element: Element): TmId | null {
    const tile = element.closest('.tm-tiles__item[data-index]');
    if (tile !== null) {
      return this.#visibleIds()[Number(tile.getAttribute('data-index'))] ?? null;
    }
    return keyedId(element.closest('[role="row"][data-tm-key]')?.getAttribute('data-tm-key') ?? null);
  }

  /**
   * A cell's text, for a link cell.
   *
   * @param column - The column.
   * @param row - The row, as the grid passes it.
   * @returns The text.
   */
  protected cellText(column: TmColumnPlan, row: unknown): string {
    return this.#formats.cell(column, row as TmPlanRow);
  }

  /**
   * Opens the row the grid activated.
   *
   * @param activation - The activation.
   */
  protected activate(activation: TmGridRowActivation<TmPlanRow>): void {
    if (this.#open(activation.row.id, activation.newTab)) {
      this.#opened(activation.via, activation.newTab);
    }
  }

  /**
   * Reports a row opened through its link: a click, a Mod- or Shift-click,
   * or a middle click on the display name's link, which the browser follows.
   *
   * @param event - The click or the auxiliary click.
   */
  protected followed(event: MouseEvent): void {
    const link = event.target instanceof Element ? event.target.closest('a.tm-search-host__link') : null;
    if (link === null || event.button !== (event.type === 'auxclick' ? 1 : 0)) {
      return;
    }
    const newTab = event.type === 'auxclick' || event.ctrlKey || event.metaKey || event.shiftKey;
    this.#lastOpened = this.#rowIdAt(link) ?? this.#lastOpened;
    // The page remembers itself before the link opens the row here (spec 0030 §7.2).
    if (!newTab) {
      this.#remember();
    }
    this.#opened('link', newTab);
  }

  /**
   * Searches the text the field emitted: on the leading and trailing edges
   * of a burst of typing, on Enter and on clear.
   *
   * @param text - The field's text.
   */
  protected typed(text: string): void {
    this.#text(text, true);
  }

  /**
   * A key in the field disarms a pending Enter; Enter itself, which arms
   * one, and a bare modifier do not.
   *
   * @param event - The keydown.
   */
  protected fieldKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && !MODIFIER_KEYS.has(event.key)) {
      this.disarm();
    }
  }

  /** Disarms a pending Enter: focus left the field, a pointer pressed, or the page navigates. */
  protected disarm(): void {
    this.#pending = null;
  }

  /**
   * Orders by the header the user clicked: ascending, descending, then the default order.
   *
   * @param sort - The grid's new order.
   */
  protected orderBy(sort: TmGridSort | null): void {
    this.#update({ order: sort === null ? undefined : sort.direction === 'desc' ? `${sort.key}:desc` : sort.key });
  }

  /**
   * Goes to a page, which pushes a history entry.
   *
   * @param page - The 1-based page.
   */
  protected goTo(page: number): void {
    this.#update({ page });
  }

  /**
   * Changes the page size, keeping the first visible row.
   *
   * @param size - The size.
   */
  protected setSize(size: number): void {
    this.#update({ size });
  }

  /**
   * Changes the selection from the grid's checkboxes.
   *
   * @param ids - The checked ids.
   */
  protected selected(ids: ReadonlySet<string | number>): void {
    this.selection.set(ids as ReadonlySet<TmId>);
  }

  /**
   * Clears what a no-matches state offers to clear: the filters, else the search text.
   *
   * @param what - What to clear.
   */
  protected clear(what: 'filters' | 'search'): void {
    if (what === 'search') {
      // A text change like the field's own, so the anchor restores the page from before the run.
      this.#text('', false);
    } else {
      this.#update({ columnFilters: undefined, filter: undefined, custom: undefined, inactive: undefined });
    }
  }

  /** Reads the query again: the error view's Try again. */
  protected retry(): void {
    this.#refresh();
  }

  /**
   * Invokes a page action, as the toolbar's controls do.
   *
   * @param id - The action's id.
   * @returns How it ended.
   */
  protected invoke(id: string): Promise<TmActionResult> {
    return this.#actions.invoke(id, {}, 'user');
  }

  /**
   * Shows a view from the toggle, which writes the current width class's
   * half of the view preference; the rows already read show again, with no
   * request.
   *
   * @param view - The view; `null` when the toggle cleared, which it never does.
   */
  protected setView(view: TmSearchView | null): void {
    if (view === null || view === this.view()) {
      return;
    }
    this.#update({ view });
    const setting = this.#setting();
    this.#telemetry.event('tm.search.view-changed', {
      view,
      list: tmSearchIsTree(setting.descriptor) && !tmSearchEffective(setting, this.#state().query).tree,
    });
  }

  /**
   * Shows a tree entity's rows as its tree or as its list, from the toggle,
   * which writes the list choice into the view preference; either way the
   * page goes back to the first.
   *
   * @param choice - `tree` or `list`; `null` when the toggle cleared, which it never does.
   */
  protected setList(choice: string | null): void {
    if (choice === null || choice === this.listChoice()) {
      return;
    }
    const list = choice === 'list';
    // The user's own choice ends a fallback's list: a tree chosen again loads again.
    this.#fallback.set(false);
    this.#apply(tmSearchUpdate(this.#setting(), this.#state(), { list: list ? true : undefined }), 'load');
    this.#telemetry.event('tm.search.view-changed', { view: this.view(), list });
  }

  /**
   * Shows a tab, from the segmented control, the tabs menu or the Filters popup.
   *
   * @param key - The tab's key; `null` when the control cleared, which it never does.
   */
  protected selectTab(key: string | null): void {
    if (key === null || key === this.tabKey()) {
      return;
    }
    this.#update({ tab: key });
    this.#telemetry.event('tm.search.filter-applied', { kind: 'tab' });
  }

  /**
   * Opens or closes the Filters popup at its button.
   *
   * @param button - The Filters button.
   * @param focusEditor - Whether the filter expression's editor takes focus as it opens.
   */
  protected openFilters(button: HTMLElement, focusEditor: boolean): void {
    this.#withPanels((panels) => panels.toggleFilters(button, focusEditor));
  }

  /** Opens the Filters popup with the filter expression's editor focused: the invalid filter's and the calculation's Edit filter. */
  protected editFilter(): void {
    if (!this.filtersOpen()) {
      this.openFilters(this.filtersButton().nativeElement, true);
    }
  }

  /**
   * Opens or closes a column's filter panel at its header's button.
   *
   * @param key - The column's key.
   * @param event - The button's click.
   */
  protected openColumnFilter(key: string, event: MouseEvent): void {
    const anchor = event.currentTarget;
    if (anchor instanceof HTMLElement) {
      this.#withPanels((panels) => panels.toggleColumn(anchor, key));
    }
  }

  /**
   * Whether a column's filter button shows as active: its filter applies, or its panel is open.
   *
   * @param key - The column's key.
   * @returns Whether it is active.
   */
  protected filterActive(key: string): boolean {
    return this.#state().query.columnFilters?.[key] !== undefined || this.#panels()?.columnOpen() === key;
  }

  /**
   * A column's filter button's name: "Filter" and the column's label, and whether its filter applies.
   *
   * @param column - The column.
   * @returns The name.
   */
  protected filterName(column: TmSearchGridColumn): string {
    return this.#filterNames().get(column.plan.key) ?? '';
  }

  /** Each filterable column's filter button's name, by the column's key. */
  readonly #filterNames = computed(() => {
    const names = new Map<string, string>();
    for (const column of this.gridColumns()) {
      if (column.filterable) {
        const active = this.#state().query.columnFilters?.[column.plan.key] !== undefined;
        names.set(column.plan.key, this.#l10n.ɵtext('tm.search.filterButton', { label: column.plan.label(), active: active ? 'true' : 'false' })());
      }
    }
    return names;
  });

  // ---------------------------------------------------------------------------
  // The state's changes
  // ---------------------------------------------------------------------------

  /**
   * Changes the query under the history and paging rules.
   *
   * @param patch - The fields to change.
   */
  #update(patch: Partial<TmSearchQuery>): void {
    const source: TmSearchReadSource =
      'order' in patch ? 'order' : 'page' in patch || 'size' in patch ? 'page' : 'q' in patch && Object.keys(patch).length === 1 ? 'typing' : 'filter';
    this.#apply(tmSearchUpdate(this.#setting(), this.#state(), patch), source);
  }

  /**
   * Answers a filter button's press with the panels: at once when they are
   * attached, else once their chunk lands, which the first press loads.
   * While it loads, only the last press is answered, so a double click
   * opens its panel once rather than opening and closing it. A failed load
   * or attach is reported and tried again on the next press; a page left
   * while the chunk loads attaches nothing.
   *
   * @param run - What the press does with the panels.
   */
  #withPanels(run: (panels: ɵTmSearchFilterPanelsApi) => void): void {
    const attached = this.#panels();
    if (attached !== null) {
      run(attached);
      return;
    }
    // A press is pending exactly while the chunk loads, so a later press only replaces it.
    const loading = this.#pendingPress !== null;
    this.#pendingPress = run;
    if (loading) {
      return;
    }
    // The app is not stable while the chunk loads, so a test or a server render waits for the panels.
    const loaded = this.#pendingTasks.add();
    void import('./tm-search-filters')
      .then((chunk: TmSearchFiltersChunk) => {
        if (this.#destroyRef.destroyed) {
          return;
        }
        const ref = this.panelsSlot().createComponent(chunk.ɵTmSearchFilterPanels);
        try {
          ref.setInput('page', this.#filtersPage);
          // The panels' queries resolve before the first toggle reaches them.
          ref.changeDetectorRef.detectChanges();
        } catch (error) {
          ref.destroy();
          throw error;
        }
        this.#panels.set(ref.instance);
        this.#pendingPress?.(ref.instance);
      })
      // A failed import or attach leaves no panels, so the next press loads the chunk again.
      .catch((error: unknown) => this.#telemetry.error(error, { area: 'tm.search' }))
      .finally(() => {
        this.#pendingPress = null;
        loaded();
      });
  }

  /**
   * Applies a transition: the state, the preferences it writes, and the URL.
   * Any change but the text's ends the run of text changes, so the next one
   * takes a new anchor; a change that did not come from the field shows its
   * text there.
   *
   * @param transition - The transition.
   * @param source - What the read it starts reports.
   * @param history - How the URL reaches history; the transition's own when omitted.
   * @param fromField - Whether the field's own text made the change, so the field already shows it.
   */
  #apply(transition: TmSearchTransition, source: TmSearchReadSource, history = transition.history, fromField = false): void {
    if (source !== 'typing') {
      this.#dropAnchor();
    }
    this.#source = source;
    this.#state.set(transition.state);
    if (!fromField) {
      this.#syncField();
    }
    // --- The preferences the change writes ---
    const entity = this.#descriptor().name;
    const { columns, view, pageSize } = transition.preferences;
    if (columns !== undefined) {
      this.#preferences.set(tmSearchColumnsKey(entity), columns);
    }
    if (view !== undefined) {
      this.#preferences.set(tmSearchViewKey(entity), view);
    }
    if (pageSize !== undefined) {
      this.#preferences.set(tmSearchPageSizeKey(entity), pageSize);
    }
    if (history !== null) {
      this.#write(transition.canonical, history);
    }
  }

  /** Reads the current query again under a new generation; the anchor's rows may be out of date now, so it drops. */
  #refresh(): void {
    this.#dropAnchor();
    this.#source = 'refresh';
    this.#generation.update((generation) => generation + 1);
  }

  /**
   * Searches a text, from the field or from Clear search. The first change
   * of a run takes the anchor, a snapshot of what shows now; a text that
   * comes back to the anchor's restores it, with no request when the anchor
   * held its result.
   *
   * @param text - The text, as typed.
   * @param fromField - Whether the field emitted it, so it shows there already.
   */
  #text(text: string, fromField: boolean): void {
    const q = tmSearchText(text, this.#descriptor().limits.maxSearchLength);
    const anchor = this.#anchor;
    if (anchor !== null && q === (anchor.query.q ?? '')) {
      this.#restore(anchor, fromField);
      return;
    }
    const state = this.#state();
    if (q === (state.query.q ?? '')) {
      // Only spaces or stripped controls changed: the query stays, and so do its rows.
      if (!fromField) {
        this.#syncField();
      }
      return;
    }
    this.#anchor ??= this.#snapshot();
    this.#restoring = null;
    this.#prefilled.set(null);
    this.#apply(tmSearchUpdate(this.#setting(), state, { q: q === '' ? undefined : q }), 'typing', undefined, fromField);
  }

  /**
   * The anchor of a run of text changes: the query now, its key and the
   * result that answers it, and the highlighted row. A result that does not
   * answer the query yet (a read still runs) is not kept, so a restore
   * reads again.
   *
   * @returns The anchor.
   */
  #snapshot(): TmSearchAnchor {
    const key = this.#key();
    const held = this.#held();
    const answered = key !== null && held.failure === null && held.result?.key === key && !this.loading();
    const scroll = this.view() === 'tiles' ? (this.tilesView()?.scrollOffset() ?? null) : null;
    return { query: this.#state().query, key, result: answered ? held.result : null, highlight: this.highlight(), scroll };
  }

  /**
   * Restores an anchor: its query whole, with a URL replace and no paging
   * rule, its rows with no request when it held them, and its highlighted
   * row. The grid restores its scroll and active cell from its store by the
   * rows' content key; the tiles take back their offset once the rows land.
   * The highlight is not seeded.
   *
   * @param anchor - The anchor.
   * @param fromField - Whether the field emitted the text that returned to it.
   */
  #restore(anchor: TmSearchAnchor, fromField: boolean): void {
    this.#anchor = null;
    const { key, result } = anchor;
    this.#prefilled.set(key === null || result === null ? null : { key, result, source: 'anchor' });
    this.#apply(tmSearchApply(this.#setting(), this.#state(), anchor.query), 'typing', undefined, fromField);
    // The restore is known by the rows it reads, not by the result object:
    // a re-read, or an anchor taken while a read ran, lands a new one.
    this.#restoring = untracked(this.#key)?.canonical ?? null;
    this.#restoreScroll = anchor.scroll;
    this.highlight.set(anchor.highlight);
  }

  /**
   * Scrolls the tiles back to an anchor's or a return's offset once the
   * restore's rows land, after they render: at once when the tiles show,
   * else once their chunk lands.
   *
   * @param result - The result that landed.
   */
  #scrollBack(result: TmSearchResult | null): void {
    const offset = this.#restoreScroll;
    if (offset === null || result === null || result.key.canonical !== this.#restoring) {
      return;
    }
    this.#restoreScroll = null;
    this.#scrollPending.set(offset);
  }

  /** Ends the run of text changes: the next one takes a new anchor, and nothing restores from memory. */
  #dropAnchor(): void {
    this.#anchor = null;
    this.#restoring = null;
    this.#restoreScroll = null;
    this.#prefilled.set(null);
  }

  /** Shows the query's text in the field when the field's own text no longer carries it. */
  #syncField(): void {
    const q = this.#state().query.q ?? '';
    if (untracked(this.#fieldQuery) !== q) {
      this.fieldText.set(q);
    }
  }

  /**
   * The field's Enter, through the driver: on a fresh result it opens the
   * highlighted row (Mod+Enter, in a new tab); on a stale one it flushes the
   * search and arms a pending open, which the result for the field's text
   * settles.
   *
   * @param rowId - The row to open; the highlighted one when omitted.
   * @param newTab - Whether it opens in a new tab.
   * @returns Whether Enter was taken; with no row to open on a fresh result, it stays the field's.
   */
  #enter(rowId: TmRowId | undefined, newTab: boolean): boolean {
    const grid = this.#rowsView();
    if (grid === undefined) {
      return false;
    }
    if (this.activation() === 'row' && untracked(this.stale)) {
      this.field()?.flush();
      this.#pending = { newTab };
      return true;
    }
    return grid.activateRow(rowId, { newTab });
  }

  /**
   * Seeds the highlight from a result that landed: the first row while focus
   * is in the field (in a search tree, the first match); otherwise, and after
   * an anchor restore, the highlighted row stays.
   *
   * @param result - The result.
   */
  #seed(result: TmSearchResult | null): void {
    if (result === null || result.key.canonical === this.#restoring || this.field()?.focused() !== true) {
      return;
    }
    const first = this.#rows()[0];
    if (first !== undefined) {
      this.highlight.set(first.id);
    }
  }

  /**
   * Settles a pending Enter once the result for the field's text is fresh:
   * its first row opens, after an anchor restore too, whatever the restored
   * highlight; an empty result or a failure disarms it, and the region's
   * state says "No matches" once the keys pause.
   *
   * @param held - What the host holds now.
   */
  #settle(held: TmSearchHeld): void {
    const pending = this.#pending;
    if (pending === null) {
      return;
    }
    this.#pending = null;
    if (held.result === null) {
      return;
    }
    const rows = this.#rows();
    if (rows.length === 0) {
      // The region's state says so, once the keys pause.
      return;
    }
    // Enter acts on the result for the field's text, so its first row opens (spec 0030 §6.3).
    const id = rows[0]!.id;
    this.highlight.set(id);
    if (this.#open(id, pending.newTab)) {
      this.#opened('pending', pending.newTab);
    }
  }

  /**
   * Copies a row's link, as an absolute URL, and says whether it was copied.
   *
   * @param id - The row.
   */
  #copyLink(id: TmId): void {
    const url = this.ɵcontext.url(id);
    if (url === null) {
      return;
    }
    const href = new URL(this.#location.prepareExternalUrl(url), this.#document.baseURI).href;
    this.keys.copyLink(this.#window, href);
  }

  /**
   * Reports a row the user opened, sampled.
   *
   * @param via - How: a pointer or the keyboard on the row, its link, or a pending Enter.
   * @param newTab - Whether it opened in a new tab.
   */
  #opened(via: 'pointer' | 'keyboard' | 'link' | 'pending', newTab: boolean): void {
    this.#telemetry.event('tm.search.open', { via, newTab }, { sampled: true });
  }

  /**
   * Listens for type-to-search: a printable key or a paste the page leaves
   * unhandled lands in the field, on the document, or on the picker modal's
   * pane in picker mode. A key typed in disarms a pending Enter, and so does
   * every pointer press.
   */
  #listen(): void {
    this.keys.listen({
      mode: this.#mode,
      scope: (this.#mode === 'picker' ? this.#element.closest('.cdk-overlay-pane') : null) ?? this.#document,
      field: () => this.field()?.input() ?? null,
      overlays: () => this.#contexts.overlays().length,
      typed: () => {
        this.#pending = null;
        this.#telemetry.event('tm.search.type-to-search', undefined, { sampled: true });
      },
      pressed: () => this.disarm(),
    });
  }

  /**
   * Follows a resize across `md`: the new class's view.
   *
   * @param from - The width class before.
   */
  #resize(from: 'narrow' | 'wide'): void {
    this.#apply(tmSearchResize(this.#setting(), this.#state(), from), 'load');
  }

  /**
   * Changes the selection.
   *
   * @param ids - The rows' ids.
   * @param mode - Whether they join it, leave it, or replace it.
   */
  #select(ids: Iterable<TmId>, mode: 'add' | 'remove' | 'replace'): void {
    const next = new Set(mode === 'replace' ? [] : this.selection());
    for (const id of ids) {
      if (mode === 'remove') {
        next.delete(id);
      } else {
        next.add(id);
      }
    }
    this.selection.set(next);
  }

  /**
   * Opens a row's target, in a new tab when asked.
   *
   * @param id - The row's id.
   * @param newTab - Whether it opens in a new tab.
   * @returns Whether the row had a target.
   */
  #open(id: TmId, newTab: boolean): boolean {
    const url = this.ɵcontext.url(id);
    if (url === null) {
      return false;
    }
    // A return highlights the row last opened (spec 0030 §7.2), in this tab or another.
    this.#lastOpened = id;
    if (newTab) {
      this.#window?.open(url, '_blank', 'noopener');
    } else {
      // The page remembers itself, then opens the row with its way back (spec 0030 §4.4, §15.1).
      this.#remember();
      void this.#router.navigateByUrl(url, { state: this.openState() });
    }
    return true;
  }

  /**
   * Preloads a row's target at idle; the URLs load each route's chunks once.
   *
   * @param row - The row.
   */
  #preload(row: TmPlanRow): void {
    const target = this.#targetOf()(row);
    if (target !== null) {
      this.#urls.preload(target);
    }
  }

  // ---------------------------------------------------------------------------
  // The page state and the tree's memory
  // ---------------------------------------------------------------------------

  /**
   * Restores a return to the page from its snapshot: the
   * selection and the expansion whatever the query's source; and when the
   * snapshot's rows are the resolved query's (the same rows, whatever the
   * columns and the view) and carry every term the request selects, those
   * rows, the highlight and the tiles' offset, with no request, or under a
   * read when the page state says they are stale. A snapshot's request is
   * compared, not only its query, so rows read under another select, order
   * or filters never restore. Runs once, as the page initializes, before
   * anything reads the rows.
   */
  #return(): void {
    const snapshot = untracked(this.#opened).snapshot;
    if (snapshot === null) {
      return;
    }
    this.selection.set(new Set(snapshot.selection));
    this.#returnedExpansion = snapshot.expanded ?? null;

    // --- Whether the snapshot's rows answer the resolved query's request ---
    const state = untracked(this.#state);
    const request = untracked(this.#request);
    const remembered = snapshot.result;
    const browse = request?.tree === 'browse';
    if (
      remembered === null ||
      request === null ||
      browse !== (snapshot.request === null) ||
      rowsIdentity(snapshot.canonical, snapshot.query, state.listFilter ?? null) !== untracked(this.#identity) ||
      !tmSearchCovers(remembered.set, request.body['select']) ||
      (snapshot.request !== null && tmSearchRereads({ ...request, ...snapshot.request }, request))
    ) {
      return;
    }

    // --- The rows, as the result of the request's read ---
    const stale = this.#pageState.isStale(this.#from);
    const key: TmSearchReadKey = {
      canonical: untracked(this.#identity),
      cols: JSON.stringify(state.query.cols ?? null),
      request,
      generation: untracked(this.#generation),
      source: 'restore',
    };
    const result: TmSearchResult = {
      ok: true,
      key,
      set: remembered.set,
      ancestors: remembered.ancestors ?? null,
      total: remembered.total,
      capped: remembered.capped,
    };
    this.#returned = { snapshot, result, stale };
    if (stale) {
      // The rows show while a read refreshes them, and the read reports a restore.
      this.#source = 'restore';
    } else {
      this.#prefilled.set({ key, result, source: 'restore' });
    }
    this.#restoring = key.canonical;
    this.highlight.set(snapshot.highlight);
    this.#restoreScroll = snapshot.scroll ?? null;
    this.#telemetry.event('tm.search.restored', { stale, rows: remembered.set.rows.length });
  }

  /**
   * Remembers the page in the tab's page state, as it is destroyed and
   * before it opens a row, keeping a stale mark a write set meanwhile; after
   * a read refused as forbidden or not found, forgets it instead. A picker's
   * advanced search and a list whose link is not valid remember nothing.
   *
   * @param keepStale - Whether a stale mark stays: not when fresh rows replace stale ones.
   */
  #remember(keepStale = true): void {
    if (this.#mode === 'picker' || untracked(this.#state).payloadInvalid) {
      return;
    }
    const kind = untracked(this.#held).failure?.error.kind;
    if (kind === 'forbidden' || kind === 'not-found') {
      this.#pageState.forget(this.#from);
      return;
    }
    this.#pageState.remember(this.#from, untracked(() => this.#pageSnapshot()), { keepStale });
  }

  /**
   * What the page remembers of itself: the query, its
   * canonical URL, the last request, and the rows on screen while they
   * answer the query (a failure leaves the rows it keeps, else none); the
   * ids in the order they show, the selection, the row last opened else
   * the highlighted one, a tree's expansion and the tiles' offset. A browse
   * tree keeps no request, and its rows are every row it read, the
   * children loaded on expand included; a search tree's ids are its
   * matches alone, in the order read, which a details page steps through
   * as it steps through a list's.
   *
   * @returns The snapshot.
   */
  #pageSnapshot(): TmSearchSnapshot {
    const key = this.#key();
    const result = this.#held().result;
    const shown = this.#shown();
    // --- The rows, while they answer the query: the same rows, read under a select that still covers it ---
    const answers =
      result !== null && key !== null && result.key.canonical === key.canonical && (result.key.cols === key.cols || !tmSearchRereads(result.key.request, key.request));
    const request = answers ? result.key.request : (key?.request ?? this.#request());
    const browse = request?.tree === 'browse';
    const set = !answers ? null : browse ? { columns: result.set.columns, rows: [result.set, ...this.#appended().sets].flatMap((read) => tmSearchCells(result.set.columns, read)) } : result.set;
    const expanded = this.#expanded();
    const tiles = this.view() === 'tiles' ? this.tilesView() : undefined;
    return {
      entity: this.#descriptor().name,
      query: this.#state().query,
      canonical: this.#canonical(),
      request: request === null || browse ? null : { route: request.route, body: request.body },
      result:
        set === null
          ? null
          : { set, ...(result!.ancestors !== null && { ancestors: result!.ancestors }), total: browse ? shown.rows.length : result!.total, capped: result!.capped },
      ids: !answers ? [] : shown.form === 'search' ? shown.matches.map((row) => row.id) : [...this.#visibleIds()],
      selection: [...this.selection()],
      highlight: this.#lastOpened ?? this.highlight(),
      ...(shown.form !== null && { expanded: [...expanded] }),
      ...(tiles !== undefined && { scroll: tiles.scrollOffset() }),
    };
  }

  /**
   * The expansion a browse tree's next read names: the page's remembered
   * expansion, read where it is asked for, never tracked; a picker's own,
   * which it remembers nowhere.
   *
   * @returns The expanded ids, oldest first.
   */
  #remembered(): ReadonlySet<TmId> {
    if (this.#mode === 'picker' || !tmSearchIsTree(untracked(this.#descriptor))) {
      return this.#pickerExpansion;
    }
    // The memory's service is made the first time a tree asks for it, so a flat page never makes it.
    this.#memory ??= untracked(() => this.#injector.get(TmTreeExpansion).expanded(this.#from));
    return untracked(this.#memory);
  }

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
    const result = untracked(this.#held).result;
    if (result?.key.request.tree !== 'browse') {
      this.#expanded.set(ids);
      return;
    }
    // --- The collapsed rows' loaded descendants close with them ---
    const loaded = [result.set, ...untracked(this.#appended).sets].flatMap((set) => untracked(this.#rowsOf)(set));
    const collapsed = [...before].filter((id) => !ids.has(id));
    const added = [...ids].filter((id) => !before.has(id));
    const closed = tmSearchDescendants(loaded, collapsed);
    const next = collapsed.length === 0 ? ids : new Set([...ids].filter((id) => !closed.has(id)));
    this.#expanded.set(next);
    if (this.#mode === 'picker') {
      this.#pickerExpansion = next;
      return;
    }
    // --- The memory: a collapse replaces it, an expand toggles one id ---
    const trees = this.#injector.get(TmTreeExpansion);
    if (collapsed.length > 0) {
      trees.replace(this.#from, tmSearchRemaining(this.#remembered(), collapsed, loaded));
    }
    for (const id of added) {
      trees.toggle(this.#from, id, true);
    }
  }

  // ---------------------------------------------------------------------------
  // The address
  // ---------------------------------------------------------------------------

  /**
   * What the page opens over: the address's query and raw fragment, and
   * when it first opens, this page's snapshot.
   *
   * @param navigation - Whether the page came here by Back or Forward.
   * @param snapshot - This page's snapshot in the tab's page state; none once the page shows, as its own state is then the page's.
   * @returns The opening.
   */
  #opening(navigation: 'open' | 'history', snapshot: TmSearchSnapshot | null = null): TmSearchOpening {
    // The location's own path keeps the raw fragment, which the router would decode.
    const address = new URL(this.#location.path(true), 'https://tellma.invalid');
    return { params: address.searchParams, hash: address.hash, snapshot, navigation };
  }

  /** Re-resolves the state after a navigation that changed the address to another query. */
  #follow(): void {
    const navigation = this.#router.lastSuccessfulNavigation()?.trigger === 'popstate' ? 'history' : 'open';
    // Planned quietly first, so the page's own writes, which change nothing, report nothing.
    if (tmSearchResolve(tmSearchQuiet(this.#setting()), this.#opening(navigation)).canonical === this.#canonical()) {
      return;
    }
    const resolution = tmSearchResolve(this.#setting(), this.#opening(navigation));
    // Another query from the address ends the run of text changes and any pending Enter, and shows its text.
    this.#dropAnchor();
    this.disarm();
    this.#source = 'load';
    this.#state.set(resolution.state);
    this.#syncField();
    this.#write(resolution.canonical, 'replace');
  }

  /**
   * Whether the app navigates away from this page: a navigation runs to
   * another page's path. The page then holds its own address writes, which
   * would cancel that navigation; a page whose chunk landed after the user
   * left also starts so.
   *
   * @returns Whether it does.
   */
  #leaving(): boolean {
    const navigation = this.#router.currentNavigation();
    return navigation !== null && tmPageStateKey(this.#router.serializeUrl(navigation.finalUrl ?? navigation.extractedUrl)) !== this.#from;
  }

  /**
   * Writes a canonical URL to the address, when it differs.
   *
   * @param canonical - The URL; empty for none.
   * @param history - Whether it pushes a history entry or replaces the current one.
   */
  #write(canonical: string, history: 'push' | 'replace'): void {
    const normalize = (url: string): string => this.#router.serializeUrl(this.#router.parseUrl(url));
    // A write while the app navigates away would cancel that navigation.
    if (this.#leaving() || canonical === '' || normalize(canonical) === normalize(this.#location.path(true))) {
      return;
    }
    void this.#router.navigateByUrl(canonical, { replaceUrl: history === 'replace' });
  }

  // ---------------------------------------------------------------------------
  // The read
  // ---------------------------------------------------------------------------

  /**
   * Runs one read: the request through the API, then the display names
   * remembered and the timing reported. Every failure resolves as an
   * outcome, so the resource never holds an error of its own.
   *
   * @param key - The read's key.
   * @param signal - The read's abort signal.
   * @returns How it ended.
   */
  async #load(key: TmSearchReadKey, signal: AbortSignal): Promise<TmSearchOutcome> {
    const started = performance.now();
    // An anchor's or a return's restore answers from memory: its result, with no request.
    const prefilled = untracked(this.#prefilled);
    if (prefilled !== null && prefilled.key === key) {
      this.#time({ ...key, source: prefilled.source }, started, prefilled.result.set.rows.length === 0 ? 'empty' : 'ok');
      return prefilled.result;
    }
    const entity = untracked(this.#descriptor).name;
    try {
      const wire = await this.#api.read<TmSearchWire>(key.request.route, key.request.body, { signal });
      const { total, capped } = tmSearchTotal(key.request, wire);
      // A details page opened from these rows renders its title at once.
      this.#names.remember(entity, wire.rows);
      this.#time(key, started, wire.rows.rows.length === 0 ? 'empty' : 'ok');
      // A browse tree's one call restores the remembered expansion's children with the roots.
      const parents = key.request.body['parentIds'];
      if (key.request.tree === 'browse') {
        this.#telemetry.timing('tm.search.tree-load', performance.now() - started, {
          ids: tmSearchIdsBucket(Array.isArray(parents) ? parents.length : 0),
          kind: 'restore',
        });
      }
      const result: TmSearchResult = { ok: true, key, set: wire.rows, ancestors: wire.ancestors ?? null, total, capped };
      this.#fetched.add(result);
      return result;
    } catch (caught) {
      const error = tmSearchApiError(caught);
      if (!(caught instanceof TmApiError)) {
        // Not the server's answer: a fault of the client's, reported as one.
        this.#telemetry.error(caught, { area: 'tm.search' });
      }
      if (error.kind !== 'cancelled') {
        this.#time(key, started, error.kind === 'query-invalid' || tmSearchArithmetic(error) !== null ? 'invalid' : 'error');
      }
      return { ok: false, key, error };
    }
  }

  /**
   * Reports a read's `tm.search.query` timing.
   *
   * @param key - The read's key.
   * @param started - When it started.
   * @param outcome - How it ended.
   */
  #time(key: TmSearchReadKey, started: number, outcome: 'ok' | 'empty' | 'invalid' | 'error'): void {
    const tree = key.request.tree ?? 'none';
    const view = untracked(this.view);
    this.#telemetry.timing('tm.search.query', performance.now() - started, { source: key.source, view, tree, outcome }, { sampled: true });
  }

  /**
   * The state of a result with no rows: no data when nothing narrows the
   * query and inactive rows are excluded, else no matches with the way out
   * it offers.
   *
   * @param query - The query.
   * @returns The state.
   */
  #emptyState(query: TmSearchQuery): TmSearchRegionState {
    const filtered = query.columnFilters !== undefined || query.filter !== undefined || query.custom !== undefined;
    if (!filtered && query.q === undefined && query.inactive !== true) {
      const create = this.create();
      return { kind: 'no-data', create: create !== null && create.reason === null ? { href: create.href, label: create.label } : null };
    }
    return { kind: 'no-matches', clear: filtered || query.inactive === true ? 'filters' : query.q !== undefined ? 'search' : null };
  }

  /**
   * The state of a failed read: the invalid filter's, the calculation's,
   * the invalid link's, else the error table's view.
   *
   * @param failure - The failure.
   * @returns The state.
   */
  #failureState(failure: TmSearchFailure): TmSearchRegionState {
    const { error, key } = failure;
    const reason = tmSearchArithmetic(error);
    if (reason !== null) {
      return { kind: 'calculation', reason };
    }
    return tmSearchRefusedState(key.request, this.#mode, error) ?? { kind: 'error', error, entity: this.#descriptor().name };
  }

  /**
   * Announces a settled answer, once: its count, the state the region shows
   * in place of rows, or that the rows on screen were kept through an
   * offline re-read. An error view says itself once its chunk lands. What
   * the host held before and has not said yet is never said: the new answer
   * supersedes it.
   *
   * @param held - What the host holds now.
   * @param previous - What it held before.
   */
  #announce(held: TmSearchHeld, previous: TmSearchHeld): void {
    this.keys.hush();
    if (held.failure?.error.kind === 'offline' && held.result !== null) {
      this.#speak(this.#l10n.ɵtext('tm.search.offline')());
      return;
    }
    const result = held.result;
    if (result !== null && result !== previous.result && result.set.rows.length > 0) {
      const count = result.total ?? result.set.rows.length;
      this.#speak(this.#l10n.ɵtext(result.capped ? 'tm.search.resultsAtLeast' : 'tm.search.results', { count })());
    }
    // The state in place of rows, said once per answer, after the keys pause.
    const shown = this.region();
    const message = shown === null ? null : tmSearchStateMessage(this.#l10n, shown);
    if (message !== null) {
      this.#speak(message);
    }
    // A leaf or a named filter from code that the server refused is a distribution's bug.
    if (held.failure !== null && held.failure !== previous.failure && tmSearchDiagnose(held.failure.key.request, this.#mode, held.failure.error)?.state === 'invalid-code') {
      this.#telemetry.event('tm.search.custom-filter-invalid');
    }
  }

  /**
   * Speaks a message in the polite live region after a pause in the keys.
   *
   * @param message - The message.
   */
  #speak(message: string): void {
    this.keys.speak(message);
  }

  /**
   * Reports each drop of a plan once per shown columns: a tile path or a
   * tree key under the declaration, a column under the columns' source.
   *
   * @param plan - The plan.
   * @param columns - The shown columns it was built for.
   */
  #reportDrops(plan: TmSelectPlan, columns: unknown): void {
    if (this.#reported.columns !== columns) {
      this.#reported = { columns, drops: new Set() };
    }
    const setting = this.#setting();
    const extra = new Set([...tmSearchTilePaths(setting), ...tmSearchTreeKeys(setting.descriptor)]);
    const from = this.#state().columnsFrom;
    for (const { key, reason } of plan.dropped) {
      const id = `${key}\n${reason}`;
      if (!this.#reported.drops.has(id)) {
        this.#reported.drops.add(id);
        this.#telemetry.event('tm.entity.column-dropped', { reason, source: extra.has(key) ? 'declaration' : from });
      }
    }
  }

  /**
   * Loads a display component once; a load that fails leaves the column's
   * cells as text and is reported.
   *
   * @param loader - The component's loader.
   */
  #loadCell(loader: TmLazyComponent): void {
    if (this.#loadingCells.has(loader)) {
      return;
    }
    this.#loadingCells.add(loader);
    componentOf(loader).then(
      (component) => this.#cells.update((cells) => new Map(cells).set(loader, component)),
      (error: unknown) => {
        this.#loadingCells.delete(loader);
        this.#telemetry.error(error, { area: 'tm.search' });
      },
    );
  }

  // ---------------------------------------------------------------------------
  // The page context and the page actions
  // ---------------------------------------------------------------------------

  /** Registers the page's context, which replaces the route host's default one. */
  #publish(): void {
    const { ɵtemplate } = this.#data;
    const template =
      ɵtemplate === undefined ? '/:t/:segment' : this.#mode === 'list' || this.#segment === undefined ? ɵtemplate : ɵtemplate.replace(':segment', this.#segment);
    this.#contexts.register(
      {
        kind: 'search',
        entity: this.#descriptor().name,
        routeTemplate: template,
        title: this.title,
        status: this.#status,
        state: computed(() => this.#contextState()),
        visible: computed(() => this.#visible()),
        errors: computed(() => this.#contextErrors()),
        actions: signal([]).asReadonly(),
      },
      this.#destroyRef,
    );
  }

  /** The page context's state: the query, the view, the list choice and the selection. */
  #contextState(): TmJson {
    const setting = this.#setting();
    const query = this.#state().query;
    const effective = tmSearchEffective(setting, query);
    const selection = [...this.selection()];
    return {
      query: query as unknown as TmJsonObject,
      view: effective.view,
      list: tmSearchIsTree(setting.descriptor) && !effective.tree,
      selectedIds: selection.slice(0, CONTEXT_SELECTED_IDS),
      selectedCount: selection.length,
    };
  }

  /** The page context's visible data: the shown columns and at most 200 rows, as displayed. */
  #visible(): TmVisibleData | undefined {
    const columns = this.#plan().columns.slice(0, VISIBLE_COLUMNS);
    const rows = this.#rows();
    const headers = this.gridColumns();
    return {
      columns: columns.map((column, index) => ({ path: column.key, label: headers[index]?.header() ?? column.label() })),
      rows: rows.slice(0, VISIBLE_ROWS).map((row) => ({ id: row.id, cells: Object.fromEntries(columns.flatMap((column) => this.#visibleCells(column, row))) })),
      total: this.#total(),
      truncated: rows.length > VISIBLE_ROWS,
    };
  }

  /**
   * A cell as the page context carries it: a navigation as its display name
   * with its id beside it, any other value as the wire sent it.
   *
   * @param column - The column.
   * @param row - The row.
   * @returns The cell's entries.
   */
  #visibleCells(column: TmColumnPlan, row: TmPlanRow): (readonly [string, TmJson])[] {
    const value = column.value(row);
    const json = (value === undefined ? null : value) as TmJson;
    if (column.kind === 'navigation') {
      return [
        [column.key, json === null ? null : this.#formats.cell(column, row)],
        [`${column.key}.Id`, json],
      ];
    }
    return [[column.key, json]];
  }

  /** The page context's errors: the invalid filter's diagnostics, else the read's error with its trace id. */
  #contextErrors(): readonly TmContextError[] {
    const failure = this.#held().failure;
    return failure === null ? [] : tmSearchContextErrors(failure.key.request, this.#mode, failure.error);
  }

  /** Registers the host's own page actions and the declaration's. */
  #register(): void {
    const actions = this.#actions;
    const destroyRef = this.#destroyRef;
    const done: TmActionResult = { outcome: 'done' };

    // --- Create, when the entity creates from this page ---
    const create = untracked(this.create);
    if (create !== null) {
      const entity = this.#descriptor().name;
      const reason = this.#permissions.disabledReason(entity, 'save');
      actions.register(
        {
          id: 'search.create',
          labelKey: this.#entities.summary(entity)!.newLabelKey,
          icon: 'plus',
          group: 'primary',
          order: 10,
          enabled: computed(() => reason() === null),
          disabledReason: reason,
          invoke: async () => {
            await this.#router.navigateByUrl(this.#tenantUrls.create(entity));
            return done;
          },
        },
        destroyRef,
      );
    }

    // --- Refresh ---
    actions.register(
      {
        id: 'search.refresh',
        labelKey: 'tm.search.refresh',
        icon: 'refresh-cw',
        group: 'primary',
        order: 20,
        invoke: () => {
          this.#refresh();
          return Promise.resolve(done);
        },
      },
      destroyRef,
    );

    // --- The query and the open, without controls of their own ---
    actions.register(
      {
        id: 'search.query',
        labelKey: 'tm.search.query',
        params: QUERY_PARAMS,
        invoke: (args) => {
          this.#update(queryPatch(args));
          return Promise.resolve(done);
        },
      },
      destroyRef,
    );
    actions.register(
      {
        id: 'search.open',
        labelKey: 'tm.search.open',
        params: OPEN_PARAMS,
        invoke: (args) => {
          const id = (args as TmJsonObject)['id'] as TmId;
          return Promise.resolve({ outcome: 'done', data: { opened: this.#open(id, false) } });
        },
      },
      destroyRef,
    );

    // --- The declaration's page actions, each keeping its own id and group ---
    for (const declared of untracked(this.#declared).pageActions ?? []) {
      this.#registerDeclared(declared);
    }
  }

  /**
   * Registers one of the declaration's page actions: shown while its
   * permission holds, over the selection when it says so, and run in the
   * host's injection context with the page's context.
   *
   * @param declared - The declared action.
   */
  #registerDeclared(declared: TmSearchPageActionDeclaration): void {
    const permitted = declared.requires === undefined ? signal(true).asReadonly() : this.#permissions.can(declared.requires[0], declared.requires[1]);
    const selection = declared.selection === true;
    this.#actions.register(
      {
        id: declared.id,
        labelKey: declared.labelKey,
        ...(declared.icon !== undefined && { icon: declared.icon }),
        // An action over the selection is a menu action whatever its group.
        group: selection ? 'menu' : (declared.group ?? 'primary'),
        ...(declared.order !== undefined && { order: declared.order }),
        destructive: declared.destructive === true,
        ...(declared.confirm !== undefined && { confirm: declared.confirm }),
        enabled: computed(() => permitted() && (!selection || this.selection().size > 0)),
        invoke: async () => {
          const ids = selection ? [...this.selection()] : [];
          await runInInjectionContext(this.#injector, () => declared.run(this.ɵcontext, ids));
          return { outcome: 'done' };
        },
      },
      this.#destroyRef,
    );
  }
}

/**
 * The last page that has rows, for a result that came back empty past the
 * end of them: a page after the first whose total says rows exist. `null`
 * for any other result, a browse tree's included.
 *
 * @param result - The result.
 * @returns The last page with rows, or `null`.
 */
function tmSearchLastPage(result: TmSearchResult): number | null {
  const { body, tree } = result.key.request;
  const { skip, take } = body;
  // An unknown or zero total, a first page or a browse tree's rows have no last page to go to.
  if (result.set.rows.length > 0 || tree === 'browse' || typeof skip !== 'number' || typeof take !== 'number' || !skip || !result.total) {
    return null;
  }
  const last = Math.ceil(result.total / take);
  return last * take > skip ? null : last;
}

/**
 * What tells a shown column from the others: an expression's text, else its path in any case.
 *
 * @param column - The column.
 * @returns Its identity.
 */
function columnIdentity(column: TmColumnInput<string>): string {
  return tmSearchIsExpression(column) ? `=${column.expression}` : tmSearchColumnKey(column).toLowerCase();
}

/**
 * The query patch `search.query`'s arguments name: each known member of
 * its type, the rest left out.
 *
 * @param args - The arguments.
 * @returns The patch.
 */
function queryPatch(args: TmJson): Partial<TmSearchQuery> {
  const given = (typeof args === 'object' && args !== null && !Array.isArray(args) ? args : {}) as TmJsonObject;
  const patch: { -readonly [K in keyof TmSearchQuery]?: TmSearchQuery[K] } = {};
  const text = (name: 'q' | 'tab' | 'filter' | 'order'): void => {
    if (typeof given[name] === 'string') {
      patch[name] = given[name];
    }
  };
  const record = (name: 'columnFilters' | 'custom'): void => {
    const value = given[name];
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      patch[name] = Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
    }
  };
  text('q');
  text('tab');
  text('filter');
  text('order');
  record('columnFilters');
  record('custom');
  if (typeof given['inactive'] === 'boolean') {
    patch.inactive = given['inactive'];
  }
  if (typeof given['page'] === 'number' && Number.isInteger(given['page']) && given['page'] >= 1) {
    patch.page = given['page'];
  }
  return patch;
}
