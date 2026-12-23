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
import { ActivatedRoute, NavigationEnd, NavigationStart, Router, RouterLink, type UrlTree } from '@angular/router';
import CircleAlert from 'lucide/dist/esm/icons/circle-alert.mjs';
import Columns3 from 'lucide/dist/esm/icons/columns-3.mjs';
import Download from 'lucide/dist/esm/icons/download.mjs';
import ExternalLink from 'lucide/dist/esm/icons/external-link.mjs';
import Funnel from 'lucide/dist/esm/icons/funnel.mjs';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';
import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs';
import Link from 'lucide/dist/esm/icons/link.mjs';
import Plus from 'lucide/dist/esm/icons/plus.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import SearchX from 'lucide/dist/esm/icons/search-x.mjs';
import Table2 from 'lucide/dist/esm/icons/table-2.mjs';
import Upload from 'lucide/dist/esm/icons/upload.mjs';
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
  type TmTenantUrls,
  type TmVisibleData,
  ɵtmChunkFailure,
  ɵTM_ROUTE_ERROR_VIEWS,
  type ɵTmRouteDataInternal,
  ɵTmRouteError,
  type ɵTmRouteErrorKind,
  ɵtmRetryInPlace,
  ɵtmRoutedTenant,
} from '@tellma/core';
import { TmConfirmations, TmFormats, TmValue, tmGridColumnFor } from '@tellma/core/entity';
import { tmPageStateKey, ɵtmStoredExpansion } from '@tellma/core/memory';
import { TmBreakpoints, ɵtmControlSize } from '@tellma/core-ui';
import { TmBadge, type TmBadgeTone } from '@tellma/core-ui/badge';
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
import { tmIsApplePlatform } from '@tellma/core-ui/keys';
import type { TmMenuItem } from '@tellma/core-ui/menu';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmPager } from '@tellma/core-ui/pager';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

import { tmSearchCanonical, tmSearchQuiet, tmSearchText, tmSearchUrl } from './tm-search-canonical';
import { tmSearchApply, tmSearchResize, tmSearchSetColumns, tmSearchUpdate, type TmSearchTransition } from './tm-search-change';
import { ɵTmSearchBulk } from './tm-search-bulk-bar';
import { ɵTmSearchMore, type ɵTmSearchMorePage } from './tm-search-more';
import type { ɵTmSearchBulkPage } from './tm-search-bulk-host';
import type { ɵTmSearchColumnEditorApi, ɵTmSearchColumnsPage } from './tm-search-columns-host';
import { ɵTM_SEARCH_CONTEXT } from './tm-search-context';
import { ɵTmSearchDrillRow } from './tm-search-drill-row';
import { tmSearchContextErrors, tmSearchDiagnose, tmSearchRefusedState } from './tm-search-diagnostics';
import type { TmSearchTabView, ɵTmSearchFilterPanelsApi, ɵTmSearchFiltersPage } from './tm-search-filters-host';
import { ɵTM_SEARCH_DEFAULT_FLEX, type TmSearchGridColumn, type TmSearchShown, type ɵTmSearchGridPage, type ɵTmSearchTreeView } from './tm-search-grid-page';
import { TmSearchKeys } from './tm-search-keys';
import {
  TM_SEARCH_EXPRESSION_LABEL,
  TM_SEARCH_MAX_COLUMNS,
  tmSearchBadgeTone,
  tmSearchBadgeTones,
  tmSearchColumnKey,
  tmSearchEffective,
  tmSearchFilterable,
  tmSearchFilterCount,
  tmSearchIsExpression,
  tmSearchIsTree,
  tmSearchMaxPage,
  tmSearchPageSizes,
  tmSearchSameColumns,
  type TmSearchDeclaration,
  type TmSearchMode,
  type TmSearchSetting,
  type TmSearchState,
  type TmSearchTarget,
  type TmSearchView,
  type TmSearchWidth,
} from './tm-search-model';
import { TmSearchPageField } from './tm-search-page-field';
import { ɵTM_SEARCH_PICKER } from './tm-search-picker';
import { tmSearchColumnsFromPreference, tmSearchColumnsKey, tmSearchPageSizeKey, tmSearchViewKey } from './tm-search-preferences';
import {
  tmSearchApiError,
  tmSearchArithmetic,
  tmSearchRereads,
  tmSearchTotal,
  type TmSearchFailure,
  type TmSearchOutcome,
  type TmSearchReadKey,
  type TmSearchReadSource,
  type TmSearchResult,
  type TmSearchWire,
} from './tm-search-read';
import { tmSearchExtraPaths, tmSearchPlan, tmSearchRequest, type TmSearchRequest } from './tm-search-request';
import { tmSearchColumnsOf, tmSearchResolve, type TmSearchOpening, type TmSearchResolution } from './tm-search-resolve';
import { TmSearchState as TmSearchStateView, tmSearchStateMessage, type TmSearchRegionState, type TmSearchStateClear } from './tm-search-state';
import { ɵTM_SEARCH_STRINGS_EN } from './tm-search-strings';
import { ɵTmSearchTabsMenu } from './tm-search-tabs-menu';
import { ɵTmSearchTiles } from './tm-search-tiles';
import { ɵTmSearchTransfer } from './tm-search-transfer';
import type { ɵTmSearchReturn, ɵTmSearchReturnHost } from './tm-search-return';
import type { ɵTmSearchTreeGrid } from './tm-search-tree-grid';
import type { ɵTmSearchTreeHost, ɵTmSearchTreeModel } from './tm-search-tree-model';

// The search host (spec 0030 §3, §5, §7, §12, §13.1, §13.4, §14, §19): the page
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
// While rows are selected, the selection bar (§12) takes the leading
// group's place; it and the page actions over the selection load once the
// first read has answered. The filter panels load on the first click of a filter
// button. The host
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
// inside their ancestors. The tree's model, with its toggle and notes, and
// the tree grid load beside the first read of a tree entity, and the tree
// of tiles the first time a tree shows as tiles; the snapshot, the return's
// rule and the page's side of the tab's page state load beside the first
// read, so a first visit's first frame carries none of them, nor the tab's
// page state or tree memory services.
//
// A chunk of the page's own that fails to load (a deferred block's, the
// declared results component, the tree's, the filter panels' or the column
// editor's) follows spec 0024 §4.4 as the route host does: it is reported,
// the worker checks for an update, and the results region shows
// client-outdated (Reload) or offline (Try again) in the rows' place. Try
// again follows the shared rule: after a module that failed to load it loads
// the document again, which keeps the drafts, since the module stays failed
// for the life of its document; while the browser is offline the view stays
// and the app says it is offline; after any other failure it loads again in
// place. A picker's page never loads the document again, since the page
// beneath the picker may hold a draft: it shows offline alone, and after a
// module's failure its Try again keeps the view and says so. The selection
// bar's and Export and Import's blocks report their failure and keep their
// own quiet fallbacks, and the return's, the owner's and a cell's chunks
// leave the page working without them.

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

/** No ids. */
const NO_IDS: ReadonlySet<TmId> = new Set();

/** No rows on screen. */
const NOTHING_SHOWN: TmSearchShown = { form: null, rows: [], matches: [], context: NO_IDS, set: null };


/** The return's module, once a page of this tab loaded it: a return reaches it at once, since only it writes snapshots. */
let returnModule: typeof import('./tm-search-return') | null = null;

/**
 * Loads the reading of `search.query`'s and `search.set-columns`'s
 * arguments, which only an invocation of either needs.
 *
 * @returns The chunk's exports.
 */
function argsChunk(): Promise<typeof import('./tm-search-args')> {
  return import('./tm-search-args');
}

/**
 * The tree's chunks (the model's and the tree grid's), once loaded, and
 * their loader, beside the filter panels' loader, which a test may replace
 * to fail a load. Internal.
 */
export const ɵtmSearchChunks: {
  /** The tree model's module, once a page of this tab loaded it: a return to a tree's page reaches it at once. */
  model: typeof import('./tm-search-tree-model') | null;
  /** The tree grid's component, which loads beside the tree model's module. */
  grid: Type<ɵTmSearchTreeGrid> | null;
  /** Loads the tree model's chunk and the tree grid's, and resolves their exports. */
  tree: () => Promise<[typeof import('./tm-search-tree-model'), typeof import('./tm-search-tree-grid')]>;
  /** Loads the filter panels' chunk and resolves its component. */
  filters: () => Promise<Type<ɵTmSearchFilterPanelsApi>>;
} = {
  model: null,
  grid: null,
  tree: () => Promise.all([import('./tm-search-tree-model'), import('./tm-search-tree-grid')]),
  filters: () => import('./tm-search-filters').then((chunk) => chunk.ɵTmSearchFilterPanels),
};

/**
 * The owner's module and its loader, which a test may replace to fail the
 * load. Internal.
 */
export const ɵtmSearchOwnerLoader: {
  /** The module, once a child entity's list of this tab loaded it: the next such list reads at once. */
  module: typeof import('./tm-search-owner') | null;
  /** Loads the owner's chunk and resolves its exports. */
  load: () => Promise<typeof import('./tm-search-owner')>;
} = { module: null, load: () => import('./tm-search-owner') };

/**
 * Whether a page of this tab has loaded the return's module and taken its
 * return, from which it remembers itself as it opens a row or is left.
 * Internal: the search testing util waits on it.
 *
 * @returns Whether it has.
 */
export function ɵtmSearchReturnLoaded(): boolean {
  return returnModule !== null;
}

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
 * A grid row's id, from the key the grid stamps on the row's element: `#`
 * and the digits for a number, `$` and the text for a text.
 *
 * @param key - The key.
 * @returns The id, or `null` for no key.
 */
function keyedId(key: string | null): TmId | null {
  return key === null ? null : key.startsWith('#') ? Number(key.slice(1)) : key.startsWith('$') ? (key.slice(1) as TmId) : null;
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

/**
 * An overlay open above the page that holds its own keys: a dialog (a modal
 * or a popover), a menu or a list of options, in an overlay pane, which a
 * page key must never reach through.
 */
const OVERLAY_ABOVE = '.cdk-overlay-pane :is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"])';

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
  plus: Plus,
  'refresh-cw': RefreshCw,
  'search-x': SearchX,
  'table-2': Table2,
};

/** A part of the page that loads in a chunk of its own on its first use: the filter panels, the column editor. */
interface TmSearchAttached<T> {
  /** The part, once its chunk has loaded and it is attached. */
  readonly instance: WritableSignal<T | null>;
  /** What the press made last does once the chunk lands; `null` while no chunk is loading. */
  pending: ((part: T) => void) | null;
}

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

/** The arguments of `search.set-columns`, as a JSON Schema: column keys and expressions, at least one and at most 50. */
const COLUMNS_PARAMS: TmJsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['columns'],
  properties: {
    columns: {
      type: 'array',
      minItems: 1,
      maxItems: TM_SEARCH_MAX_COLUMNS,
      items: {
        oneOf: [
          { type: 'string', minLength: 1 },
          { type: 'object', additionalProperties: false, required: ['expression'], properties: { expression: { type: 'string', minLength: 1 } } },
        ],
      },
    },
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
 * Loads the entity picker's advanced search page, the search page in the
 * picker's modal, from a chunk of its own. Internal: the picker page loads
 * it through the search entry point.
 *
 * @returns The page's component.
 */
export function ɵtmSearchPickerPage(): Promise<Type<unknown>> {
  return import('./tm-search-picker-page').then((chunk) => chunk.TmSearchPickerPage);
}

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
 * What a deferred block of the search page renders when its chunk did not
 * load: nothing of its own, since a toolbar's slot has no room for a view.
 * It reports the failure and hands it to the page, whose results region
 * shows the chunk's error view; hidden, for a block the page works without,
 * it only reports it. Internal.
 */
@Component({ selector: 'tm-search-chunk-failed', changeDetection: ChangeDetectionStrategy.OnPush, template: '' })
class TmSearchChunkFailed {
  /** Reports the block's failure and, unless hidden, hands it to the page. */
  constructor() {
    // Angular gives an @error block no error object, so the failure is worded as a module's failure reads, in the
    // fewest words the shared rule knows it by.
    const error = Error('Loading chunk');
    inject(TmTelemetry).error(error, { area: 'tm.search' });
    if (!(inject(ElementRef).nativeElement as HTMLElement).hidden) {
      inject(TmSearchHost).ɵchunkFailed(error);
    }
  }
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
    TmBadge,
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
    TmPageHeader,
    TmPager,
    TmProgressBar,
    TmSearchStateView,
    TmSearchChunkFailed,
    TmSearchPageField,
    TmSegment,
    TmSegmented,
    TmSkeleton,
    TmValue,
    ɵTmRouteError,
    ɵTmSearchBulk,
    ɵTmSearchDrillRow,
    ɵTmSearchMore,
    ɵTmSearchTabsMenu,
    ɵTmSearchTiles,
    ɵTmSearchTransfer,
  ],
  providers: [{ provide: ɵTM_SEARCH_CONTEXT, useFactory: (): TmSearchContext => inject(TmSearchHost).ɵcontext }],
  host: {
    '(document:keydown)': 'pageKey($event)',
    '(document:focusin)': 'focusMoved($event)',
    '(document:focusout)': 'focusMoved($event)',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The header: the title and the search field, then Create and the page actions at the toolbar's start, Refresh
         and the pager at its end. A picker's modal title stands for the page's, and its toolbar keeps the pager, the
         page size and the view toggle, with New while the picker offers its Create. -->
    <tm-page-header>
      @if (crumbHref) {
        <!-- A drill-through list's crumb: back to the page the drill came from. -->
        <a tmPageBack data-tm-crumb [href]="crumbHref" (click)="goBack($event)">{{ crumbTitle() }}</a>
      }
      @if (mode !== 'picker') {
        <h1 tmPageTitle tabindex="-1" [id]="ids.title">{{ title() }}</h1>
      }

      <!-- The tabs, in the form the width fixes: a segmented control from lg, a menu button sized to the widest
           label at sm and md; below sm they sit in the Filters popup. A deferred block whose chunk does not load
           here or below hands the failure to the results region, which shows the chunk's error view. -->
      <!-- Each form's code (the segmented control with the form-field contract it implements, the menu button
           with its menu) loads apart from the route's, right after the first render, over a stand-in of its
           geometry, so nothing after it on the row moves as the control lands: the segmented control's is its
           track with each tab's label unpainted, the menu button's the same button, inert, with every label in
           one cell and the chevron's empty box. The segmented control's wrapper hands its size step down. Each
           stand-in sits beside the block: the block inserts the control before its first update, which the
           control sits out of layout until, and the global styles hide the stand-in only then. -->
      @if (tabsForm() === 'segmented') {
        <span tmPageTitleExtra class="tm-search-host__deferred" [attr.data-size]="viewSize()">
          @defer (on immediate) {
            <tm-segmented data-tm-tabs [ariaLabel]="text.tabs()" [value]="tabKey()" (valueChange)="selectTab($event)">
              @for (tab of tabs(); track tab.key) {
                <tm-segment [value]="tab.key" [label]="tab.label" />
              }
            </tm-segmented>
          } @error {
            <tm-search-chunk-failed />
          }
          <span class="tm-search-host__segmented-placeholder" aria-hidden="true">
            <span class="tm-search-tabs-standin">
              @for (tab of tabs(); track tab.key) {
                <span>{{ tab.label }}</span>
              }
            </span>
          </span>
        </span>
      }
      @if (tabsForm() === 'menu') {
        <span tmPageTitleExtra class="tm-search-host__deferred">
          @defer (on immediate) {
            <tm-search-tabs-menu [tabs]="tabs()" [tabKey]="tabKey()" [label]="text.tabs()" (tabSelect)="selectTab($event)" />
          } @error {
            <tm-search-chunk-failed />
          }
          <span class="tm-search-tabs-menu-standin" inert>
            <button tmButton type="button" variant="ghost">
              <span>
                @for (tab of tabs(); track tab.key) {
                  <span [class.tm-search-tabs-menu-standin__current]="tab.key === tabKey()">{{ tab.label }}</span>
                }
              </span>
            </button>
          </span>
        </span>
      }

      <!-- The search field, from the first frame, so the header never shifts; it grows to fill a phone's row. -->
      <tm-search-page-field
        tmPageHeaderEnd="grow"
        [driver]="driver"
        [(text)]="fieldText"
        [maxLength]="maxLength()"
        [titleId]="titleId"
        (searched)="typed($event)"
        (key)="fieldKey($event)"
        (left)="disarm()"
      />

      <!-- The Filters button: the funnel, with the count as a badge on its corner, as the app bar's buttons carry
           theirs, and the count in its name; the error tone while the filter expression is not valid. -->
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
        [title]="text.filters()"
        (click)="openFilters(filtersButton, false)"
      >
        <tm-icon [svg]="glyphs.funnel" />
        <tm-counter placement="overlay" [value]="filterCount()" [tone]="filterInvalid() ? 'attention' : 'accent'" />
      </button>

      <!-- Create: a link while the user may create, else a button that says why not; its icon, then its label but in the
           narrowest form.
           Each block has one root element, which the header projects by its selector. While rows are selected, the
           selection bar takes the leading group's place: Create, the page actions and More leave it. -->
      @if (!selecting() && createLink(); as action) {
        <a tmButton tmPageToolbar variant="primary" data-tm-create [routerLink]="action.href" [attr.aria-label]="compact() ? action.label : null">
          <tm-icon [svg]="glyphs.create" />
          @if (!compact()) {
            {{ action.label }}
          }
        </a>
      }
      @if (!selecting() && createRefused(); as action) {
        <button
          tmButton
          tmPageToolbar
          type="button"
          variant="primary"
          data-tm-create
          [disabledReason]="action.reason"
          [attr.aria-label]="compact() ? action.label : null"
        >
          <tm-icon [svg]="glyphs.create" />
          @if (!compact()) {
            {{ action.label }}
          }
        </button>
      }
      <!-- A picker's New: the picker's own Create, over the search page, while the picker offers it. -->
      @if (pickerCreate(); as label) {
        <button
          tmButton
          tmPageToolbar
          type="button"
          variant="primary"
          data-tm-create
          [attr.aria-label]="compact() ? label : null"
          (click)="createInPicker()"
        >
          <tm-icon [svg]="glyphs.create" />
          @if (!compact()) {
            {{ label }}
          }
        </button>
      }

      <!-- Export and Import, whose code loads apart from the route's right after the first render; below sm their
           items open More, and while rows are selected the selection bar has their place. A picker has neither. -->
      <!-- Their stand-in, the same buttons inert, so out of the tab order and the accessibility tree (the global styles
           draw the chevron's empty box), holds their place from the first frame, so the page actions after them never move. It sits beside the block, not in its placeholder,
           which the block drops before the controls' first update. Its data-transfer says which controls show: Export and
           Import ('import'), Export alone ('export'), or none (no attribute); the global styles show it to match, and hide it once
           the controls render or their chunk fails. -->
      @if (bulkPage !== null) {
        <span tmPageToolbar class="tm-search-host__transfer">
          @defer (on immediate) {
            <tm-search-transfer [page]="bulkPage" />
          } @error {
            <!-- Reported, and hidden, which hides the stand-in: the page works without Export and Import. -->
            <tm-search-chunk-failed hidden />
          }
          <span class="tm-search-transfer-standin" inert [attr.data-transfer]="transfer()">
            <button tmButton><tm-icon [svg]="glyphs.export" /><span class="tm-search-transfer-label">{{ text.export() }}</span></button>
            <button tmButton><tm-icon [svg]="glyphs.import" /><span class="tm-search-transfer-label">{{ text.import() }}</span></button>
          </span>
        </span>
      }

      <!-- The declaration's primary page actions, after Create, Export and Import. -->
      @for (action of primaryActions(); track action.id) {
        <button tmButton tmPageToolbar type="button" [attr.data-tm-action]="action.id" [pending]="running().has(action.id)" (click)="invoke(action.id)">
          @if (action.icon) {
            <tm-icon [name]="action.icon" />
          }
          {{ action.label }}
        </button>
      }

      <!-- A drill-through list's chips and Open in, lazily, while its link is valid. -->
      @if (mode === 'list' && !selecting() && region()?.kind !== 'invalid-link') {
        <span tmPageToolbar class="tm-search-host__drill-row">
          @defer (on immediate) {
            <tm-search-drill-row [filter]="state().listFilter" />
          } @error {
            <tm-search-chunk-failed />
          }
        </span>
      }

      <!-- More: the menu page actions; in the narrowest form, every declared one, and below sm the trailing group's
           Refresh and toggles, folded. The menu's code loads the first time it holds anything, so a page whose menu
           stays empty never downloads it. -->
      <span tmPageToolbar class="tm-search-host__more">
        @defer (when menuActions().length > 0 || folded()) {
          <tm-search-more [page]="morePage" />
        } @error {
          <tm-search-chunk-failed />
        }
      </span>

      <!-- The selection bar while rows are selected, and the page actions over the selection: its code loads once the
           first read has answered, since no row can be selected before, so the route's first load neither carries nor
           waits on any of it. A picker's selection has no bar. The leading group gives way to the bar only once the
           bar is there, so a chunk still loading, or one that failed to, leaves the leading group as it was. -->
      @if (bulkPage !== null) {
        <span tmPageToolbar class="tm-search-host__bulk">
          @defer (when !firstLoad()) {
            <tm-search-bulk [page]="bulkPage" />
          } @error {
            <!-- Reported, with no bar: the page keeps its leading group, and rows can still be checked and cleared in the results. -->
            <tm-search-chunk-failed hidden />
          }
        </span>
      }

      <!-- Refresh re-reads the query; the pager ends the toolbar. Neither renders while the first load's
           skeleton shows: the pager's status takes its width only once the total is known, so the end slot
           would widen and move. The empty slot draws no box, and the pair arrives with the first answer in
           its final geometry. Each block has one root element, which the header projects by its selector. A
           picker has no Refresh. Below sm (spec 0030 §3.2), Refresh and the toggles fold into More, so the
           trailing group is the pager alone, and while rows are selected the pager leaves too: the selection
           bar takes the whole row, and the pager returns on Clear. -->
      @if (!firstLoad() && mode !== 'picker' && !compact()) {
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
      @if (!firstLoad() && !(compact() && selecting())) {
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
           component has no views, and a picker no Tree/List toggle. -->
      @if (!firstLoad() && !hatched() && !folding()) {
        <span tmPageToolbarEnd class="tm-search-host__separator" aria-hidden="true"></span>
      }
      @if (!firstLoad() && !hatched() && mode !== 'picker' && !compact() && treeModel(); as tree) {
        <!-- The toggle ships with the tree's model, which a tree entity's first read waits for, so it shows with the rows. -->
        <span tmPageToolbarEnd class="tm-search-host__deferred">
          <ng-container *ngComponentOutlet="tree.part; inputs: { part: 'toggle', model: tree }" />
        </span>
      }
      @if (!firstLoad() && !hatched() && !folding()) {
        <span tmPageToolbarEnd class="tm-search-host__deferred" [attr.data-size]="viewSize()">
          @defer (on immediate) {
            <tm-segmented data-tm-view labels="xl" [ariaLabel]="text.view()" [value]="view()" (valueChange)="setView($event)">
              <tm-segment value="grid" icon="table-2" [label]="text.viewGrid()" />
              <tm-segment value="tiles" icon="layout-grid" [label]="text.viewTiles()" />
            </tm-segmented>
          } @error {
            <tm-search-chunk-failed />
          }
          <!-- The toggle's stand-in in its exact geometry, from the global styles: the track, two segments that draw
               an icon's box each, and their labels under the toggle's own container rule; so the swap moves nothing.
               It sits beside the block, not in its placeholder, which the block drops before the toggle's first
               update: it keeps the place until that update, and then gives way in the same frame. -->
          <span class="tm-search-view-standin" aria-hidden="true">
            <span>
              <span>{{ text.viewGrid() }}</span>
              <span>{{ text.viewTiles() }}</span>
            </span>
          </span>
        </span>
      }
    </tm-page-header>

    <!-- A tree's notes, which ship with its model: over the rows, the notice of a tree too large to load at once. -->
    @if (treeModel(); as tree) {
      <ng-container *ngComponentOutlet="tree.part; inputs: { part: 'notice', model: tree }" />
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
      <tm-progress-bar class="tm-search-host__progress" [active]="!chunk() && (stale() || (hatched() && body() === null))" [label]="text.loading()" />

      @if (chunk(); as kind) {
        <!-- A chunk of the page's that did not load: client-outdated with Reload, or offline with Try again, in
             the rows' place, since the page cannot work as it should until it loads. -->
        <tm-route-error [view]="chunkViews[kind]" (retry)="retryChunk()" />
      } @else if (hatched()) {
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
            [selectable]="mode === 'picker' && selectable"
            [selectedIds]="selection()"
            (selectedIdsChange)="selected($event)"
            [keyed]="keyed()"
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
        } @error {
          <tm-search-chunk-failed />
        } @placeholder {
          <div class="tm-search-host__tiles-placeholder">
            @for (row of skeletonRows; track row) {
              <tm-skeleton />
            }
          </div>
        }
      } @else if (treeView() !== null) {
        <!-- A tree grid over the same columns and handlers. Its code loaded beside the tree's model, before which the
             rows keep the list's skeleton. -->
        <ng-container #treeGrid="ngComponentOutlet" [ngComponentOutlet]="treeGridComponent" [ngComponentOutletInputs]="{ page: gridPage }" />
      } @else {
        <tm-grid
          class="tm-search-host__grid"
          [class.tm-grid--keyed]="keyed()"
          [class.tm-grid--no-range]="activation() === 'row'"
          [gridId]="gridId()"
          [contentKey]="contentKey()"
          [data]="rows()"
          [rowId]="rowId"
          [loading]="firstLoad()"
          [rowHeaders]="false"
          [rowActivation]="activation()"
          [selectable]="selectable"
          [selectedIds]="selection()"
          (selectedIdsChange)="selected($event)"
          [(activeRowId)]="highlight"
          [orderBy]="sort()"
          (orderByChange)="orderBy($event)"
          (rowActivate)="activate($event)"
          [extraMenuItems]="rowMenu()"
        >
          <!-- Each column is at least its declared width and takes a share of the spare room in that proportion, so the
               columns fill the page until the user resizes one, which fixes them all where they stand. -->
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
              [minWidth]="column.width"
              [flex]="column.width ?? defaultFlex"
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
                    dot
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
                <!-- A declared badge: the value's text in its tone. -->
                @case ('badge') {
                  <ng-template tmGridDisplay let-row="row">
                    @if (cellText(column.plan, row); as text) {
                      <tm-badge [tone]="badgeTone(column, row)">{{ text }}</tm-badge>
                    }
                  </ng-template>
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

          <!-- The Columns button heads the row-end column in every state, and opens the column editor; a picker shows
               the code default's columns, with no editor and no row-end column. -->
          @if (choosesColumns) {
            <ng-template tmGridRowEndHeader>
              <button
                tmGridHeaderAction
                type="button"
                data-tm-columns
                [active]="columnsOpen()"
                [attr.aria-label]="text.chooseColumns()"
                [title]="text.chooseColumns()"
                (click)="openColumns($event)"
              >
                <tm-icon [svg]="glyphs.columns" />
              </button>
            </ng-template>
          }

          <!-- The first load: skeleton rows in the grid's place, under its header, on the grid's own tracks, so each
               bar sits under its column at every width; an empty cell holds the checkbox column's track. -->
          <div *tmGridLoading class="tm-search-host__skeleton" data-tm-skeleton>
            @for (row of skeletonRows; track row) {
              <div class="tm-search-host__skeleton-row">
                @if (selectable) {
                  <span></span>
                }
                @for (column of gridColumns(); track column.plan.key) {
                  <span class="tm-search-host__skeleton-cell">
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
                [choosesColumns]="choosesColumns"
                (clear)="clear($event)"
                (retry)="retry()"
                (edit)="editFilter()"
                (chooseColumns)="chooseColumns()"
              />
            }
          </div>
        </tm-grid>
      }
    </div>

    <!-- Under the rows, a tree's legend: what its grey rows are. -->
    @if (treeModel(); as tree) {
      <ng-container *ngComponentOutlet="tree.part; inputs: { part: 'legend', model: tree }" />
    }

    <!-- Where the filter panels and the column editor attach once their chunks load. -->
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

  /** The picker page's setup, when the page runs as an entity picker's advanced search; `null` on a route. */
  readonly #picker = inject(ɵTM_SEARCH_PICKER, { optional: true });

  /**
   * The page's path, such as `/17/customers`. In picker mode it is `/`: the
   * modal opens outside the routes, under the root route, so it names no
   * tenant and the picker's tenant is never read from it.
   */
  readonly #path =
    '/' +
    this.#route.snapshot.pathFromRoot
      .flatMap((route) => route.url)
      .map((segment) => segment.path)
      .join('/');

  /** The page-state key of this page, which a row it opens finds it by, and the key of its tree's remembered expansion. */
  private readonly from = tmPageStateKey(this.#path);

  // The page's own tenant's URL builders: the app may navigate out of the
  // tenant while the page still shows, and its links keep their tenant. The
  // page routes under a tenant, the first segment of its path; a picker's
  // modal opens outside the routes, over the routed tenant, and links nowhere.
  readonly #tenantUrls: TmTenantUrls = this.#picker !== null ? this.#urls : this.#urls.forTenant(ɵtmRoutedTenant(this.#path)!);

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

  /** Where the page runs: a picker's advanced search under a picker page, a drill-through list on the list route, else the entity's search page. */
  protected readonly mode: TmSearchMode = this.#picker !== null ? 'picker' : this.#data.ɵentity === 'list' ? 'list' : 'page';

  /** The routed segment, such as `centers` or `sales-invoice-lines`. */
  readonly #segment: string | undefined = this.#route.snapshot.params['segment'] as string | undefined;

  /** The entity's descriptor, rebuilt when the language, the permissions or the settings move. */
  private readonly descriptor = computed<TmEntityDescriptor>(() => this.#entities.get(this.entity()));

  /** The entity's merged declaration, as far as the page reads it. */
  readonly #declared = computed(() => (this.#entities.declaration(this.entity()) ?? {}) as Partial<TmEntityDeclarationInput<string>>);

  /** The declaration members the query model reads. */
  readonly #declaration = computed<TmSearchDeclaration>(() => {
    const { columns, orderBy, tile, badges, filters, tabs } = this.#declared();
    return { columns, orderBy, tile, badges, filters, tabs } as TmSearchDeclaration;
  });

  /** The width class: narrow below `md`. */
  readonly #width = computed<TmSearchWidth>(() => (this.#breakpoints.atLeast('md')() ? 'wide' : 'narrow'));

  /** The entity's three search preferences. */
  readonly #preferenceSignals = computed(() => {
    const entity = this.descriptor().name;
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
      mode: this.mode,
      descriptor: this.descriptor(),
      declaration: this.#declaration(),
      width: this.#width(),
      preferences: { columns: preferences.columns(), view: preferences.view(), pageSize: preferences.pageSize() },
      ...(this.mode === 'list' && this.#segment !== undefined && { segment: this.#segment }),
      fixedLeaves: this.#picker?.fixedLeaves,
      ownerPaths: this.#ownerWay()?.paths,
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
   * A picker's advanced search has no address and no page state: it opens
   * over the text its field held.
   */
  readonly #resolution = linkedSignal<string, TmSearchResolution>({
    source: this.entity,
    computation: () =>
      untracked(() => {
        if (this.#picker !== null) {
          return tmSearchResolve(this.#setting(), { text: this.#picker.text });
        }
        const navigation = this.#router.currentNavigation() ?? this.#router.lastSuccessfulNavigation();
        // Only the return's code writes a snapshot, so a page that opens before it has loaded has none.
        const snapshot = returnModule?.ɵtmSearchRecall(this.#injector, this.from) ?? null;
        return tmSearchResolve(this.#setting(), this.#opening(navigation?.trigger === 'popstate' ? 'history' : 'open', snapshot));
      }),
  });

  /** The query state, resolved from the address when the page opens and changed by the page's controls. */
  protected readonly state = linkedSignal<TmSearchResolution, TmSearchState>({
    source: this.#resolution,
    computation: (opened) => opened.state,
  });

  /** The state's canonical URL: empty in picker mode and for a list's invalid payload. */
  private readonly canonical = computed(() => tmSearchUrl(this.#setting(), this.state()));

  /**
   * What identifies the state's rows: the canonical URL's path and the
   * canonical query, less the shown columns and the view, which change what
   * shows of the rows but not which rows. Whether a changed column set needs
   * the rows again is the select comparison's to decide.
   */
  private readonly identity = computed(() => {
    const state = this.state();
    // A member set to undefined drops out of the JSON.
    const rows = { ...state.query, cols: undefined, view: undefined };
    const path = this.canonical().split(/[?#]/)[0] ?? '';
    return JSON.stringify({ path, query: rows, list: state.listFilter ?? null });
  });

  /** The shown columns, by identity: a change of anything else keeps them. */
  readonly #columns = computed(() => this.state().columns);

  /** The refresh generation, which Refresh, Try again and a reconnect bump. */
  private readonly generation = signal(0);

  /**
   * The select plan, built once per change of the columns, and again when
   * the descriptor rebuilds; nothing else in the state or the setting
   * builds it, but the owner's code landing does, which adds a child
   * entity's owner keys. It is built quietly: the host reports its drops
   * once each.
   */
  readonly #plan = computed<TmSelectPlan>(() => {
    const columns = this.#columns();
    // A child entity's list plans its owner's keys once the owner's code has landed.
    this.#ownerWay();
    const setting = { ...untracked(this.#setting), descriptor: this.descriptor(), declaration: this.#declaration() };
    return tmSearchPlan(tmSearchQuiet(setting), { ...untracked(this.state), columns });
  });

  /**
   * The rows request; `null` for a list whose payload is not valid, which
   * reads nothing, and for a child entity's list until the owner's code has
   * landed, so its rows arrive with their links. A browse tree's names the remembered expansion's parents
   * as they stand when the request is built, so a refresh reads them again;
   * a rebuilt request that names other parents reads nothing.
   */
  private readonly request = computed<TmSearchRequest | null>(() => {
    const state = this.state();
    this.generation();
    return state.payloadInvalid || this.#ownerPending() ? null : tmSearchRequest(this.#setting(), state, this.#plan(), { expanded: untracked(() => this.remembered()) });
  });

  // ---------------------------------------------------------------------------
  // The read: its key, its resource and what the host holds of it
  // ---------------------------------------------------------------------------

  /** The anchor or the return a restore applied: its key, which reads nothing, and the result that answers it. */
  readonly #prefilled = signal<TmSearchPrefilled | null>(null);

  /** The key of the last read whose rows answer one language alone; `null` for none. */
  readonly #localized = signal<TmSearchReadKey | null>(null);

  /** What started the next read, for its timing. */
  #source: TmSearchReadSource = 'load';

  /** The rows a return restored from the page state, which the first result holds; `null` for none. */
  private restored: TmSearchResult | null = null;

  /**
   * The read's key: a new one for a new identity (another page, or a query
   * that picks other rows) or a new generation, and for a rebuilt request
   * the held one cannot answer (a column whose terms the select gains, a
   * language switch under a text order or under rows that answer the language
   * they were read in alone, a moved permission); otherwise the held key, so a column removal, a view toggle or a scalar order reads
   * nothing.
   */
  private readonly key = linkedSignal<
    {
      readonly identity: string;
      readonly cols: string;
      readonly request: TmSearchRequest | null;
      readonly generation: number;
      readonly slot: number;
      readonly localized: TmSearchReadKey | null;
    },
    TmSearchReadKey | null
  >({
    source: () => ({
      identity: this.identity(),
      cols: JSON.stringify(this.state().query.cols ?? null),
      request: this.request(),
      generation: this.generation(),
      slot: this.#l10n.contentSlot(),
      localized: this.#localized(),
    }),
    computation: (next, previous) => {
      if (next.request === null) {
        return null;
      }
      // An anchor restore reads its own key again, which the loader answers with the anchor's result and no
      // request, unless the rebuilt request is one the anchor's result cannot answer (spec 0030 §5.2, §5.4).
      const { key: prefilled, result } = untracked(this.#prefilled) ?? {};
      if (
        prefilled !== undefined &&
        !(result!.localized && prefilled.slot !== next.slot) &&
        next.identity === prefilled.canonical &&
        next.cols === prefilled.cols &&
        next.generation === prefilled.generation &&
        !tmSearchRereads(prefilled.request, next.request)
      ) {
        return prefilled;
      }
      const held = previous?.value ?? null;
      const fresh =
        held === null ||
        next.generation !== previous!.source.generation ||
        next.identity !== held.canonical ||
        (next.localized === held && next.slot !== held.slot) ||
        tmSearchRereads(held.request, next.request);
      if (!fresh) {
        return held;
      }
      // A rebuilt request over the same query re-reads as a refresh does.
      const source = held !== null && next.identity === held.canonical && next.generation === previous!.source.generation ? 'refresh' : this.#source;
      return { canonical: next.identity, cols: next.cols, request: next.request, generation: next.generation, slot: next.slot, source };
    },
  });

  /** The read, from start to abort. */
  readonly #read = resource({
    params: () => this.key() ?? undefined,
    loader: ({ params, abortSignal }) => this.#load(params, abortSignal),
  });

  /** The last result and the last failure, held while a new read runs; a return's remembered rows before any read. */
  private readonly held = linkedSignal<TmSearchOutcome | undefined, TmSearchHeld>({
    source: () => this.#read.value(),
    computation: (outcome, previous) => {
      const restored = this.restored;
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

  /**
   * Whether a read runs, or waits for the owner's code: an anchor's or a
   * return's restore, which answers from memory, does not count.
   */
  protected readonly loading = computed(() => (this.#read.isLoading() && this.key() !== this.#prefilled()?.key) || this.#ownerPending());

  /** Each row set's planned rows, built once per set while the plan stays, so a tree's appended children leave its other rows as they were. */
  private readonly rowsOf = computed(() => {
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
   * The rows on screen, read through the current plan: a list's rows, or a
   * tree's, which its model derives once it has loaded. Their wire cells
   * line up with them for the tiles.
   */
  private readonly shown = computed<TmSearchShown>(() => {
    const result = this.held().result;
    if (result === null) {
      return NOTHING_SHOWN;
    }
    if (result.key.request.tree !== null) {
      return this.#tree()?.shown() ?? NOTHING_SHOWN;
    }
    const rows = this.rowsOf()(result.set);
    return { form: null, rows, matches: rows, context: NO_IDS, set: result.set };
  });

  /** The rows on screen. */
  readonly #rows = computed<readonly TmPlanRow[]>(() => this.shown().rows);

  /** The rows the query matched: a search tree's context rows left out. */
  readonly #matches = computed<readonly TmPlanRow[]>(() => this.shown().matches);

  /** The rows on screen, by id. */
  readonly #byId = computed(() => new Map(this.#rows().map((row) => [row.id, row])));

  /** The ancestors of a search tree's matches. */
  readonly #ancestors = computed<readonly TmPlanRow[]>(() => {
    const ancestors = this.held().result?.ancestors;
    return ancestors ? this.rowsOf()(ancestors) : [];
  });

  /** The total, `null` while unknown: a browse tree's is its rows on screen, children loaded on expand included. */
  readonly #total = computed(() => (this.shown().form === 'browse' ? this.#rows().length : (this.held().result?.total ?? null)));

  /** Whether the total is a lower bound. */
  readonly #capped = computed(() => this.held().result?.capped ?? false);

  /** The read's state, as the context and the page context publish it. */
  readonly #status = computed<'loading' | 'ready' | 'error'>(() => {
    if (this.state().payloadInvalid) {
      return 'error';
    }
    if (this.loading()) {
      return 'loading';
    }
    return this.held().failure === null ? 'ready' : 'error';
  });

  /** The error the last read failed with. */
  readonly #error = computed(() => this.held().failure?.error ?? null);

  // ---------------------------------------------------------------------------
  // The tree: its model, loaded for a tree entity, and what the views bind of it
  // ---------------------------------------------------------------------------

  /** The tree's model, once its chunk has loaded for a tree entity; `null` for a flat one, and until then. */
  readonly #tree = signal<ɵTmSearchTreeModel | null>(null);

  /** The tree's model, whose parts the page renders: the Tree/List toggle, the too-large notice and the legend. */
  protected readonly treeModel: Signal<ɵTmSearchTreeModel | null> = this.#tree.asReadonly();

  /** The tree the views bind; `null` while the rows show as a list. */
  protected readonly treeView = computed<ɵTmSearchTreeView | null>(() => this.#tree()?.view() ?? null);

  /** The ids of the rows on screen in the order they show: a tree's visible rows, depth first through the expanded ones. */
  private readonly visibleIds = computed<readonly TmId[]>(() => {
    const shown = this.shown();
    return shown.form === null ? shown.rows.map((row) => row.id) : (this.#tree()?.visibleIds() ?? []);
  });

  // ---------------------------------------------------------------------------
  // The selection, the highlight and the targets
  // ---------------------------------------------------------------------------

  /** The selected rows' ids, across pages. */
  protected readonly selection = signal<ReadonlySet<TmId>>(new Set());

  /** Whether the selection bar has rendered, so it can take the leading group's place. */
  readonly #bulkReady = signal(false);

  /** Whether rows are selected and the selection bar is there, so it takes the toolbar's leading group's place. */
  protected readonly selecting = computed(() => this.#bulkReady() && this.selection().size > 0);

  /** The highlighted row's id. */
  protected readonly highlight: WritableSignal<TmId | null> = signal<TmId | null>(null);

  /**
   * The owner's module, which a child entity's list loads: `null` until it
   * lands, `false` when it failed to load (the rows then read without their
   * owner's links).
   */
  readonly #ownerModule = signal<typeof import('./tm-search-owner') | null | false>(ɵtmSearchOwnerLoader.module);

  /** Whether a child entity's list waits for the owner's code before it reads. */
  readonly #ownerPending = computed(() => this.mode === 'list' && this.descriptor().owner !== undefined && this.#ownerModule() === null);

  /** In a drill-through list of a child entity, the way its rows reach their top-level owner, once the owner's code has landed; `null` otherwise. */
  readonly #ownerWay = computed(() => {
    const module = this.#ownerModule();
    // The owner's module finds no way up for an entity that is no child.
    return module && this.mode === 'list' ? module.tmSearchOwnerOf(this.descriptor(), this.#entities) : null;
  });

  /** The way up while the user may open the owner's details page (which also requires that the owner has one); `null` otherwise. */
  readonly #owner = computed(() => {
    const owner = this.#ownerWay();
    return owner !== null && this.#permissions.allows(owner.entity, 'details')() ? owner : null;
  });

  /** Whether a row opens its own details page: the user may open it, outside a picker, for an entity that is no child. */
  readonly #details = computed(() => this.mode !== 'picker' && this.descriptor().owner === undefined && this.#permissions.allows(this.descriptor().name, 'details')());

  /**
   * The target of a row: its declared link, else its details page while the
   * user may open it, else in a drill-through list a child row's owner;
   * `null` for none, and always in a picker, whose rows link nowhere. Each
   * row's is built once: its URL, and the URL parsed as the links bind it,
   * since a target may carry a query, which a string link would encode into
   * its path.
   */
  readonly #targetOf = computed(() => {
    const entity = this.descriptor().name;
    const rowLink = this.mode === 'picker' ? undefined : this.#declared().rowLink;
    const details = this.#details();
    const owner = this.#owner();
    const module = this.#ownerModule();
    const cache = new WeakMap<TmPlanRow, TmSearchTarget | null>();
    return (row: TmPlanRow): TmSearchTarget | null => {
      let target = cache.get(row);
      if (target === undefined) {
        // A declared link runs in the host's injection context, so it may inject the URLs.
        const url = rowLink
          ? untracked(() => runInInjectionContext(this.#injector, () => rowLink(row)))
          : details
            ? this.#tenantUrls.details(entity, row.id)
            : owner !== null && module
              ? module.tmSearchOwnerTarget(owner, row, this.#tenantUrls)
              : null;
        target = url === null ? null : { url, tree: this.#router.parseUrl(url) };
        cache.set(row, target);
      }
      return target;
    };
  });

  /**
   * Whether the keys drive the results from where focus rests: the search
   * field, or, outside a picker, the title, `main` or the page itself. The
   * grid and the tiles then tint their active row, the one Enter opens;
   * their own focus counts in their styles.
   */
  protected readonly keyed = signal(true);

  /** A column's share of the spare room when it declares no width. */
  protected readonly defaultFlex = ɵTM_SEARCH_DEFAULT_FLEX;

  /** Whether rows open: a picker's pick, a declared link, the details page the user may open, or a list's child row's owner. */
  protected readonly activation = computed(() =>
    this.mode === 'picker' || this.#declared().rowLink !== undefined || this.#details() || this.#owner() !== null
      ? 'row'
      : 'none',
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
    computation: () => untracked(this.state).query.q ?? '',
  });

  /** The field's `maxlength`: the entity's longest search; none while the limits are unknown. */
  protected readonly maxLength = computed(() => this.descriptor().limits.maxSearchLength || null);

  /** The text the result on screen (or the failure in its place) answers; `null` before any read lands. */
  readonly #answered = computed(() => {
    const held = this.held();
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
  readonly #fieldQuery = computed(() => tmSearchText(this.fieldText(), this.descriptor().limits.maxSearchLength));

  /** The field. */
  private readonly field = viewChild(TmSearchPageField);

  /** The grid, while the page shows one. */
  private readonly grid = viewChild(TmGrid);

  /** The tree grid's outlet, while the page shows a tree. */
  private readonly treeGrid = viewChild<NgComponentOutlet<ɵTmSearchTreeGrid>>('treeGrid');

  /** The grid or the tree grid on screen. */
  readonly #table = computed(() => this.grid() ?? this.treeGrid()?.componentInstance?.grid());

  /** The page as the tree grid reads it: its own members, by the names the tree grid's input lists. */
  protected readonly gridPage = this as unknown as ɵTmSearchGridPage;

  /** The tree grid's component, which has loaded whenever the rows show as a tree; `null` before. */
  protected get treeGridComponent(): Type<ɵTmSearchTreeGrid> | null {
    return ɵtmSearchChunks.grid;
  }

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
    stepActiveRow: (by) => this.#rowsView()?.stepActiveRow?.(by) ?? false,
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
  private lastOpened: TmId | null = null;

  /** The results read from the server, as against restored from memory. */
  private readonly fetched = new WeakSet<TmSearchResult>();

  /** The page's side of the tab's page state, once the return's code has loaded; `null` until then, and in picker mode. */
  #returns: ɵTmSearchReturn | null = null;

  /** The page's keys: type-to-search, and the pause the live region waits for. */
  protected readonly keys = new TmSearchKeys();

  /** The ids the header and the field name each other by. */
  protected readonly ids = ((page) => ({ title: `tm-search-title-${page}`, region: `tm-search-region-${page}` }))(++pages);

  /**
   * The row context menu's own items, after the grid's copy items: they open
   * or copy the target of the row the menu was opened on, and a menu opened
   * on a header, on the row-end cell or with no rows offers neither, nor
   * does a picker's, whose rows link nowhere.
   */
  protected readonly rowMenu = computed<readonly TmMenuItem[]>(() => {
    // The grid's row ids are the rows' own, as the grid's `rowId` reads them.
    const id = (this.#table()?.menuRowId() ?? null) as TmId | null;
    return this.mode === 'picker' || this.activation() === 'none' || id === null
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

  /**
   * The grid's identity, so the widths survive navigation and a picker never
   * shares a page's: `picker.search.<entity>`, or `picker.2.search.<entity>`
   * in a picker modal opened from inside another.
   */
  protected readonly gridId = computed(() => `${this.#picker?.gridPrefix ?? ''}${this.mode === 'list' ? 'list' : 'search'}.${this.descriptor().name}`);

  /** Whether the rows show checkboxes: everywhere but a single picker's page, whose activation is its pick. */
  protected readonly selectable = this.#picker?.multiple !== false;

  /** Whether the columns can be chosen: everywhere but a picker, which shows the code default's. */
  protected readonly choosesColumns = this.mode !== 'picker';

  /** The id of the title the search field is described by: the page's, or a picker's modal title. */
  protected titleId = this.ids.title;

  /**
   * The drill state the list opened with, which its crumb keeps while the
   * list writes its own address.
   */
  readonly #drill = this.#drillState();

  /**
   * Where a drill-through list's crumb leads: the page the drill came from,
   * from the history entry's drill state, or the reports page for a bare
   * link; `null` outside a list.
   */
  readonly #crumbUrl: string | null = this.#drill?.fromUrl ?? (this.mode === 'list' ? this.#tenantUrls.search('core.Report') : null);

  /**
   * The crumb's title: the drill's source page's, or, for a bare link, the
   * reports page's label in the current language.
   */
  protected readonly crumbTitle: Signal<string> = computed(() => this.#drill?.fromTitle ?? this.#entities.label('core.Report', true)());

  /** The crumb's `href`, which a modified click or the browser's own menu follows; `null` without a crumb. */
  protected readonly crumbHref: string | null = this.#crumbUrl && this.#location.prepareExternalUrl(this.#crumbUrl);

  /** The grid's content key: the identity of the rows on screen, which changes when another result lands. */
  protected readonly contentKey = computed(() => this.held().result?.key.canonical ?? '');

  /** The rows the grid binds: none while a failure or a first load shows. */
  protected readonly rows = this.#rows;

  /** A row's id. */
  protected readonly rowId = (row: TmPlanRow): TmId => row.id;

  /** Whether the toolbar takes its narrowest form, below `sm`. */
  protected readonly compact = computed(() => !this.#breakpoints.atLeast('sm')());

  /** Whether Refresh and the toggles fold into More, outside a picker below `sm`, so the trailing group is the pager alone. */
  protected readonly folding = computed(() => this.compact() && this.mode !== 'picker');

  /** Whether More holds them now: folding, once the first answer is in, while no rows are selected. */
  protected readonly folded = computed(() => this.folding() && !this.firstLoad() && !this.selecting());

  /** The skeleton rows of a first load. */
  protected readonly skeletonRows = Array.from({ length: SKELETON_ROWS }, (_, index) => index);

  /** The columns as the grid binds them. */
  protected readonly gridColumns = computed<readonly TmSearchGridColumn[]>(() => {
    const plan = this.#plan();
    const descriptor = this.descriptor();
    const declaration = this.#declaration();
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
      // A badge column, unless a display component draws it.
      const tones = display === null ? tmSearchBadgeTones(declaration, column.key) : null;
      return {
        plan: column,
        config,
        header: computed(() => (expression ? column.key : column.label()) + zone()),
        expression,
        width: (input !== null && 'width' in input ? input.width : undefined) ?? config.width,
        sortable: column.kind !== 'expression' && config.sortable === true,
        cell:
          display !== null
            ? 'display'
            : link
              ? 'link'
              : tones !== null
                ? 'badge'
                : column.kind === 'navigation' || column.kind === 'image' || column.kind === 'file'
                  ? 'value'
                  : 'static',
        display,
        tones,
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
  protected readonly view = computed<TmSearchView>(() => tmSearchEffective(this.#setting(), this.state().query).view);

  /** The setting, for the tiles' layout. */
  protected readonly setting = this.#setting;

  /** A row's target, for the tiles' title links. */
  protected readonly targetFn = this.#targetOf;

  /** The wire cells of the rows on screen, in their order, which name the tiles. */
  protected readonly heldSet = computed(() => this.shown().set);

  /**
   * Whether the page edits what it lists: every mode but a drill-through
   * list, which has no filter expression for the invalid filter's and the
   * calculation's states to offer Edit filter on, and imports nothing.
   */
  protected readonly editable = this.mode !== 'list';

  /** The declared tabs, each with its label in the active language. */
  protected readonly tabs = computed<readonly TmSearchTabView[]>(() =>
    (this.#declaration().tabs ?? []).map((tab) => ({ key: tab.key, label: this.#l10n.ɵtext(tab.labelKey)() })),
  );

  /** The shown tab's key; `null` when none is declared. */
  protected readonly tabKey = computed(() => tmSearchEffective(this.#setting(), this.state().query).tab?.key ?? null);

  /** The tabs' form, fixed by the width: in the Filters popup below `sm`, a menu button at `sm` and `md`, a segmented control from `lg`. */
  protected readonly tabsForm = computed<'popup' | 'menu' | 'segmented' | null>(() => {
    if (this.tabs().length === 0) {
      return null;
    }
    return !this.#breakpoints.atLeast('sm')() ? 'popup' : !this.#breakpoints.atLeast('lg')() ? 'menu' : 'segmented';
  });

  /** The segmented controls' size step, by the controls' own rule, which their wrappers hand down to the stand-ins. */
  protected readonly viewSize = ɵtmControlSize(signal(undefined));

  /** The Filters button. */
  private readonly filtersButton = viewChild.required<ElementRef<HTMLButtonElement>>('filtersButton');

  /** Where the filter panels and the column editor attach. */
  private readonly panelsSlot = viewChild.required('panels', { read: ViewContainerRef });

  /** The filter panels, once their chunk has loaded. */
  readonly #panels: TmSearchAttached<ɵTmSearchFilterPanelsApi> = { instance: signal(null), pending: null };

  /** The column editor, once its chunk has loaded. */
  readonly #editor: TmSearchAttached<ɵTmSearchColumnEditorApi> = { instance: signal(null), pending: null };

  /** Whether the Filters popup is open. */
  protected readonly filtersOpen = computed(() => this.#panels.instance()?.filtersOpen() ?? false);

  /** Whether the column editor is open. */
  protected readonly columnsOpen = computed(() => this.#editor.instance()?.open() ?? false);

  /** How many filters the query applies, as the Filters button counts them. */
  protected readonly filterCount = computed(() => tmSearchFilterCount(this.#setting(), this.state().query, this.tabsForm() === 'popup'));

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
    query: computed(() => this.state().query),
    drawer: computed(() => !this.#breakpoints.atLeast('sm')()),
    tabs: computed(() => (this.tabsForm() === 'popup' ? this.tabs() : [])),
    update: (patch) => this.#update(patch),
  };

  /** What the column editor reads of the page and how it changes the shown columns. */
  readonly #columnsPage: ɵTmSearchColumnsPage = {
    setting: this.#setting,
    columns: this.#columns,
    plan: this.#filtersPage.columns,
    drawer: this.#filtersPage.drawer,
    capped: computed(() => this.state().columnsCapped === true),
    setColumns: (columns) => this.#setColumns(columns),
    resetWidths: () => this.#table()?.resetColumnWidths(),
  };

  /** The declaration's results component, once loaded. */
  protected readonly body = signal<Type<unknown> | null>(null);

  /** Why a chunk of the page's did not load, once the update check answers; `null` while none has failed. */
  protected readonly chunk = signal<ɵTmRouteErrorKind | null>(null);

  /** The inline views of a chunk that did not load. */
  protected readonly chunkViews = ɵTM_ROUTE_ERROR_VIEWS;

  /** The first chunk that did not load: what its load rejected with, and what loads it again in place; `null` while none has failed. */
  #chunkFailure: { readonly error: unknown; readonly again?: () => void } | null = null;

  /** The grid's order: the order column's, while it shows. */
  protected readonly sort = computed<TmGridSort | null>(() => {
    const order = this.state().query.order;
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
    const effective = tmSearchEffective(setting, this.state().query);
    const browse = this.request()?.tree === 'browse';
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
      if (this.state().payloadInvalid) {
        return { kind: 'invalid-link' };
      }
      const held = this.held();
      if (held.result !== null) {
        // A page past the end shows nothing while the last page with rows loads.
        return held.result.set.rows.length > 0 || tmSearchLastPage(held.result) !== null ? null : this.#emptyState(held.result.key);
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
  protected readonly firstLoad = computed(() => this.loading() && this.held().result === null && this.region() === null);

  /** The Create control: its URL, label and disabled reason; `null` when the entity cannot create from this page. */
  protected readonly create = computed(() => {
    const entity = this.descriptor().name;
    const summary = this.#entities.summary(entity);
    if (this.mode !== 'page' || summary === undefined || !summary.operations.includes('save') || !this.#entities.ɵhasDetailsPage(summary)) {
      return null;
    }
    return {
      href: this.#tenantUrls.create(entity),
      label: this.#l10n.ɵtext(summary.newLabelKey)(),
      reason: this.#permissions.disabledReason(entity, 'save')(),
    };
  });

  /** The router state a row opens with: this page's state key and the shown page, for the details page's stepping. */
  protected readonly openState = computed(() => ({ tmFrom: this.from, tmPage: this.state().query.page ?? 1 }));

  /** A picker's New: its label while the picker offers its Create, which the picker has judged; `null` else, and outside a picker. */
  protected readonly pickerCreate = computed(() => {
    const summary = this.#entities.summary(this.descriptor().name);
    return this.#picker?.create === undefined || summary === undefined ? null : this.#l10n.ɵtext(summary.newLabelKey, undefined, summary.labelFallback)();
  });

  /** Runs a picker's New: the picker page opens its Create over the search page, with the search field's text. */
  protected createInPicker(): void {
    this.#picker?.create?.(untracked(this.fieldText));
  }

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

  /** The declared page actions the toolbar shows: not over the selection, and permitted; none in a picker. */
  readonly #declaredActions = computed(() =>
    (this.mode === 'picker' ? [] : (this.#declared().pageActions ?? [])).filter(
      (action) => action.selection !== true && (action.requires === undefined || this.#permissions.can(action.requires[0], action.requires[1])()),
    ),
  );

  /** The declared `primary` page actions, as buttons after Create; in the narrowest form, and while rows are selected, none. */
  protected readonly primaryActions = computed(() =>
    this.compact() || this.selecting()
      ? []
      : this.#declaredActions()
          .filter((action) => (action.group ?? 'primary') === 'primary')
          .map((action) => ({ id: action.id, icon: action.icon, label: this.#l10n.ɵtext(action.labelKey)() })),
  );

  /**
   * The More menu's items: the `menu` page actions, and in the narrowest
   * form Export's and Import's, then every declared one; none while rows
   * are selected.
   */
  protected readonly menuActions = computed<readonly TmMenuItem[]>(() => {
    const running = this.#actions.running();
    if (this.selecting()) {
      return [];
    }
    return [
      ...(this.bulkPage?.more()?.() ?? []),
      ...this.#declaredActions()
        .filter((action) => this.compact() || action.group === 'menu')
        .map((action) => ({
          id: action.id,
          label: this.#l10n.ɵtext(action.labelKey)(),
          ...(action.icon !== undefined && { icon: action.icon }),
          disabled: running.has(action.id),
          action: () => void this.invoke(action.id),
        })),
    ];
  });

  /** What the More menu reads: its own items, the fold, and the toggles' view and tree, which a hatch's page has none of. */
  protected readonly morePage: ɵTmSearchMorePage = {
    actions: this.menuActions,
    folded: this.folded,
    view: computed(() => (this.hatched() ? null : this.view())),
    tree: computed(() => (this.hatched() ? null : this.treeModel())),
    setView: (view) => this.setView(view),
  };

  /**
   * Which of Export and Import show, from `sm` up while no rows are
   * selected, by the operation they rest on: `import` when the entity
   * imports (Export, a menu its file for import and its template join, and
   * Import), `export` for a plain Export alone, as in a drill-through list,
   * which imports nothing, and `undefined` for neither.
   */
  protected transfer(): 'import' | 'export' | undefined {
    const operations = this.ɵcontext.descriptor.operations;
    // The first of the two the page offers: import brings Export with it.
    return this.compact() || this.selecting()
      ? undefined
      : (['import', 'export'] as const).find((operation) => operations.has(operation) && (operation === 'export' || this.editable));
  }

  /** The ids of the page actions running, which their buttons show busy. */
  protected readonly running: Signal<ReadonlySet<string>>;

  /** The glyphs of the field, the toolbar, the grid and the row menu; the new-tab arrow points along the reading direction. */
  protected readonly glyphs = {
    refresh: RefreshCw,
    create: Plus,
    export: Download,
    import: Upload,
    columns: Columns3,
    funnel: Funnel,
    newTab: { node: ExternalLink, mirrorInRtl: true },
    link: Link,
  };

  /** The field's, the toolbar's, the grid's and the row menu's labels, each its key's under `tm.search`. */
  protected readonly text = Object.fromEntries(
    ['refresh', 'export', 'import', 'chooseColumns', 'loading', 'openInNewTab', 'copyLink', 'tabs', 'view', 'viewGrid', 'viewTiles', 'filters'].map((key) => [key, this.#l10n.ɵtext(`tm.search.${key}`)]),
  ) as Readonly<Record<'refresh' | 'export' | 'import' | 'chooseColumns' | 'loading' | 'openInNewTab' | 'copyLink' | 'tabs' | 'view' | 'viewGrid' | 'viewTiles' | 'filters', Signal<string>>>;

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

  /** What the selection bar and the Export and Import controls read of the page; `null` in a picker, which has none of them. */
  protected readonly bulkPage: ɵTmSearchBulkPage | null;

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
    const descriptor = this.descriptor;
    this.ɵcontext = {
      mode: this.mode,
      get descriptor(): TmEntityDescriptor {
        return descriptor();
      },
      query: computed(() => this.state().query),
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
        return row === undefined ? null : (this.#targetOf()(row)?.url ?? null);
      },
    };
    this.bulkPage =
      this.mode === 'picker'
        ? null
        : {
            context: this.ɵcontext,
            compact: this.compact,
            selecting: this.selecting,
            request: this.request,
            more: signal<Signal<readonly TmMenuItem[]> | null>(null),
            actions: computed(() => (this.#declared().pageActions ?? []).filter((action) => action.selection === true)),
            injector: this.#injector,
            region: this.ids.region,
            speak: (message) => this.#speak(message),
            ready: () => this.#bulkReady.set(true),
          };

    // --- A child entity's list loads the owner's code, once per tab; its rows read once it has landed ---
    effect(() => {
      if (this.#ownerPending()) {
        ɵtmSearchOwnerLoader.load().then(
          // The module stays for the tab's next child list.
          (module) => this.#ownerModule.set((ɵtmSearchOwnerLoader.module = module)),
          (error: unknown) => {
            // The rows then read without their owner's links.
            this.#telemetry.error(error, { area: 'tm.search' });
            this.#ownerModule.set(false);
          },
        );
      }
    });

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
      const state = this.state();
      if (untracked(() => this.#leaving())) {
        return;
      }
      const setting = tmSearchQuiet({ ...untracked(this.#setting), descriptor: this.descriptor(), declaration: this.#declaration() });
      const { columns, from } = tmSearchColumnsOf(setting, state.columnsFrom === 'url' ? state.query.cols : undefined);
      const shown = new Set(state.columns.map(columnIdentity));
      if (columns.some((column) => !shown.has(columnIdentity(column)))) {
        untracked(() => {
          // A change of the columns ends the run of text changes.
          this.#dropAnchor();
          this.state.set({ ...state, query: tmSearchCanonical(setting, { ...state.query, cols: undefined }, columns), columns, columnsFrom: from });
          this.#write(this.canonical(), 'replace');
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
      const href = this.held().result === null ? null : (this.createLink()?.href ?? null);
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
      const held = this.held();
      if (held !== announced) {
        const previous = announced;
        announced = held;
        untracked(() => this.#announce(held, previous));
      }
    });

    // --- The offline view re-reads once the API is online again ---
    effect(() => {
      const online = this.#api.online();
      const offline = this.held().failure?.error.kind === 'offline';
      if (!offline) {
        this.#awaitingOnline = false;
      } else if (!online) {
        this.#awaitingOnline = true;
      } else if (this.#awaitingOnline) {
        this.#awaitingOnline = false;
        untracked(() => this.#refresh());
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
      const failure = this.held().failure;
      if (failure?.error.kind === 'limit' && failure.key.request.tree !== 'browse' && (untracked(this.state).query.page ?? 1) > 1) {
        untracked(() => this.apply(tmSearchUpdate(this.#setting(), this.state(), { page: undefined }), 'page', 'replace'));
      }
    });

    // --- A page past the end of the rows (rows deleted meanwhile, a stale link) loads the last page with rows ---
    effect(() => {
      const result = this.held().result;
      const last = result === null ? null : tmSearchLastPage(result);
      if (last !== null) {
        untracked(() => this.apply(tmSearchUpdate(this.#setting(), this.state(), { page: last > 1 ? last : undefined }), 'page', 'replace'));
      }
    });

    // --- A result that lands seeds the highlight while focus is in the field; a fresh result settles a pending Enter ---
    let landed: TmSearchResult | null = null;
    effect(() => {
      const held = this.held();
      const stale = this.stale();
      untracked(() => {
        if (held.result !== landed) {
          landed = held.result;
          this.#seed(held.result);
          this.#scrollBack(held.result);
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
    let previous: TmEntityDescriptor | null = null;
    effect(() => {
      const next = this.descriptor();
      const current = this.#l10n.language();
      untracked(() => {
        // The first run sees no move: a return's restore stays.
        if (previous !== null && next !== previous && current === language) {
          this.#dropAnchor();
        }
        previous = next;
        language = current;
      });
    });

    // --- Back, Forward and a link to this page with another query re-resolve the state; a navigation to another
    // page or through history disarms a pending Enter, while the page's own address writes do not. The navigation
    // that created the page resolved its state already, with the page state ---
    const creating = this.#router.currentNavigation()?.id ?? null;
    this.#router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && (event.navigationTrigger === 'popstate' || tmPageStateKey(event.url) !== this.from)) {
        this.disarm();
      } else if (event instanceof NavigationEnd && event.id !== creating) {
        this.#follow();
      }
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
    // --- A picker's field is described by its modal's title, which stands for the page's (the page is in the DOM by now) ---
    this.titleId = this.#picker?.titleId() ?? this.titleId;

    // --- A picker page takes the page's view, its context and its rows, once the entity input is set ---
    this.#picker?.attach({ context: this.ɵcontext, shown: this.shown });

    // --- A return: the remembered rows, with no request unless they are stale (the entity input is set by now) ---
    this.#return();

    // --- The declaration's results component, loaded beside the first read (the entity input is set by now) ---
    // A load that fails shows the chunk's error view, whose Try again may load it again in place.
    const search = this.#declared().search;
    if (search !== undefined) {
      const load = (): void =>
        void componentOf(search).then(
          (component) => this.body.set(component),
          (error: unknown) => {
            this.#telemetry.error(error, { area: 'tm.search' });
            this.ɵchunkFailed(error, load);
          },
        );
      load();
    }

    this.#publish();
    this.#register();
    this.#listen();
    this.#write(this.canonical(), 'replace');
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
   * A badge cell's tone.
   *
   * @param column - The column.
   * @param row - The row, as the grid passes it.
   * @returns The tone the declaration names for the row's value, else `neutral`.
   */
  protected badgeTone(column: TmSearchGridColumn, row: unknown): TmBadgeTone {
    return column.tones === null ? 'neutral' : tmSearchBadgeTone(column.tones, column.plan.value(row as TmPlanRow));
  }

  /**
   * A row's target, for its link.
   *
   * @param row - The row, as the grid passes it.
   * @returns The URL, parsed, or `null`.
   */
  protected targetOf(row: unknown): UrlTree | null {
    return this.#targetOf()(row as TmPlanRow)?.tree ?? null;
  }

  /**
   * Follows a drill-through list's crumb: back through history when the
   * entry before is the page the drill came from, else to its URL.
   *
   * @param event - The crumb's click.
   */
  protected goBack(event: MouseEvent): void {
    // Only the crumb, which shows only in a list, binds this; a modified click is the browser's.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    // The drill navigated here with its state, which the list's own address writes keep (spec 0034 §8.3).
    // Past an entry the list pushed, the entry before is the list's own, and a tab may hold none before this one: the
    // crumb then opens the source page. A click comes from a browser's document, so the window is there; only a
    // browser without the Navigation API falls back on the history's length, which also counts the entries after.
    const { history, navigation } = this.#window as { readonly history: History; readonly navigation?: Navigation };
    const drill = this.#drillState();
    if (drill && drill.back !== false && (navigation?.canGoBack ?? history.length > 1)) {
      this.#location.back();
    } else {
      void this.#router.navigateByUrl(this.#crumbUrl!);
    }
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
      return this.visibleIds()[Number(tile.getAttribute('data-index'))] ?? null;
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
      this.#reportOpen(activation.via, activation.newTab);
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
    this.lastOpened = this.#rowIdAt(link) ?? this.lastOpened;
    // The page remembers itself before the link opens the row here (spec 0030 §7.2).
    if (!newTab) {
      this.#returns?.open();
    }
    this.#reportOpen('link', newTab);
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

  /**
   * Drives the results while focus rests on no control: on the title, where a
   * navigation or a return puts it, or on the page itself. The keys do what
   * they do from the field: the vertical arrows, PageUp and PageDown move the
   * highlight, the horizontal arrows step a tile (in the reading direction),
   * and Enter opens the highlighted row, with Mod in a new tab. A picker's
   * results answer only inside its dialog, and none answer while a dialog,
   * a menu or a list is open above the page, though its focus fell to the
   * body.
   *
   * @param event - The keydown.
   */
  protected pageKey(event: KeyboardEvent): void {
    const target = event.target;
    if (
      this.mode === 'picker' ||
      event.defaultPrevented ||
      !(target instanceof HTMLElement) ||
      (target !== this.#document.body && !target.matches('[tmPageTitle], main')) ||
      // A dialog, menu or list open above the page owns the keys, though its focus fell to the body.
      this.#document.querySelector(OVERLAY_ABOVE) !== null
    ) {
      return;
    }
    // Mod (⌘ on Apple, Ctrl elsewhere) means a new tab on Enter; any other modifier leaves the key alone.
    const apple = tmIsApplePlatform();
    const mod = apple ? event.metaKey : event.ctrlKey;
    if (event.altKey || event.shiftKey || (apple ? event.ctrlKey : event.metaKey) || (mod && event.key !== 'Enter')) {
      return;
    }
    const driver = this.driver;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        driver.moveActiveRow(event.key === 'ArrowDown' ? 1 : -1);
        break;
      case 'PageDown':
      case 'PageUp':
        driver.moveActiveRow((event.key === 'PageDown' ? 1 : -1) * driver.pageStep());
        break;
      case 'ArrowRight':
      case 'ArrowLeft': {
        const forward = (event.key === 'ArrowRight') !== (getComputedStyle(target).direction === 'rtl');
        if (driver.stepActiveRow?.(forward ? 1 : -1) !== true) {
          return;
        }
        break;
      }
      case 'Enter':
        if (event.repeat || !driver.activateRow(undefined, { newTab: mod })) {
          return;
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  /**
   * Follows focus to say whether the keys drive the results from where it
   * rests: on a focusin, the element focused; on a focusout, the one focus
   * goes to, or none (the page itself).
   *
   * @param event - The focusin or focusout.
   */
  protected focusMoved(event: FocusEvent): void {
    const target = event.type === 'focusin' ? event.target : event.relatedTarget;
    this.keyed.set(
      target === null ||
        (target instanceof HTMLElement &&
          ((target.matches('[data-tm-search]') && this.#element.contains(target)) ||
            (this.mode !== 'picker' && (target === this.#document.body || target.matches('[tmPageTitle], main'))))),
    );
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
   * Clears what an empty state offers to clear: the filters or the search
   * text, or the tree, which leaves the rows as a list.
   *
   * @param what - What to clear.
   */
  protected clear(what: TmSearchStateClear): void {
    if (what === 'tree') {
      this.treeModel()?.setList(true);
    } else if (what === 'search') {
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
   * Hands the page a chunk of its own that did not load, which its caller
   * has reported: the first such failure asks the worker whether an update
   * explains it, and the results region then shows client-outdated (Reload)
   * or offline (Try again) in the rows' place; a picker's page shows offline
   * alone, since a Reload would take the page beneath the picker with it. A
   * later failure keeps the view; when it is a module's, it becomes the
   * failure Try again acts on, since only a new document recovers a module.
   * Internal: the page's deferred blocks hand their failures here.
   *
   * @param error - What the load rejected with.
   * @param again - What loads the chunk again in place, when Try again may.
   */
  ɵchunkFailed(error: unknown, again?: () => void): void {
    if (this.#chunkFailure === null) {
      this.#chunkFailure = { error, again };
      // Spec 0024 §4.4: an update the worker has, or failed to get, means the client is outdated; else the
      // recovery reload, a workaround for a Chromium bug (@tellma/core's boot/tm-script-recovery.ts).
      void ɵtmChunkFailure(this.#injector, error, this.mode !== 'picker' && 'lazy').then((kind) => this.chunk.set(kind));
    } else if (!ɵtmRetryInPlace(this.#injector, error, false)) {
      // With no reload, the shared rule only answers whether a load may run again in place, which it may not after a
      // module's failure: that failure is the one Try again acts on, since only a new document recovers it.
      this.#chunkFailure = { error };
    }
  }

  /**
   * The chunk's offline view's Try again, on the shared rule: after a module
   * that failed to load, loads the document again, or keeps the view and
   * says why it does not, as over a page with unsaved changes when this page
   * is a picker's; after any other failure, clears the view and loads again
   * in place, or with the next press for a part a press loads.
   */
  protected retryChunk(): void {
    const failure = this.#chunkFailure!;
    if (ɵtmRetryInPlace(this.#injector, failure.error)) {
      this.#chunkFailure = null;
      this.chunk.set(null);
      failure.again?.();
    }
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
      list: tmSearchIsTree(setting.descriptor) && !tmSearchEffective(setting, this.state().query).tree,
    });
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
   * Opens or closes the column editor at the Columns button.
   *
   * @param event - The button's click.
   */
  protected openColumns(event: MouseEvent): void {
    const anchor = event.currentTarget;
    if (anchor instanceof HTMLElement) {
      this.#withEditor((editor) => editor.toggle(anchor));
    }
  }

  /** Opens the column editor at the Columns button: the calculation's Columns. */
  protected chooseColumns(): void {
    const button = this.#element.querySelector<HTMLElement>('[data-tm-columns]');
    if (button !== null && !this.columnsOpen()) {
      this.#withEditor((editor) => editor.toggle(button));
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
    return this.state().query.columnFilters?.[key] !== undefined || this.#panels.instance()?.columnOpen() === key;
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
        const active = this.state().query.columnFilters?.[column.plan.key] !== undefined;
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
    this.apply(tmSearchUpdate(this.#setting(), this.state(), patch), source);
  }

  /**
   * Shows other columns, from the column editor or `search.set-columns`:
   * the URL replaced and the preference written; an addition reads again,
   * and a removal or a move re-renders the held rows. Each change of the
   * shown columns reports `columns-changed`; the same columns at the code
   * default only end the stored preference.
   *
   * @param columns - The columns, in their order.
   */
  #setColumns(columns: readonly TmColumnInput<string>[]): void {
    const state = this.state();
    const transition = tmSearchSetColumns(this.#setting(), state, columns);
    const shown = transition.state.columns;
    const same = tmSearchSameColumns(shown, state.columns);
    // The same columns from another source still apply: Reset to default ends a preference that shows the default.
    if (same && transition.state.columnsFrom === state.columnsFrom) {
      return;
    }
    this.apply(transition, 'filter');
    if (same) {
      return;
    }
    const count = shown.length;
    this.#telemetry.event('tm.search.columns-changed', {
      count: count > 10 ? '11+' : count > 5 ? '6-10' : '1-5',
      expressions: shown.filter(tmSearchIsExpression).length,
    });
  }

  /**
   * Answers a filter button's press with the panels, which the first press
   * loads.
   *
   * @param run - What the press does with the panels.
   */
  #withPanels(run: (panels: ɵTmSearchFilterPanelsApi) => void): void {
    this.#attach(this.#panels, ɵtmSearchChunks.filters, this.#filtersPage, run);
  }

  /**
   * Answers a press of the Columns button with the column editor, which the
   * first press loads.
   *
   * @param run - What the press does with the editor.
   */
  #withEditor(run: (editor: ɵTmSearchColumnEditorApi) => void): void {
    this.#attach(this.#editor, () => import('./tm-search-columns').then((chunk) => chunk.ɵTmSearchColumnEditor), this.#columnsPage, run);
  }

  /**
   * Answers a press with a part that loads in a chunk of its own: at once
   * when it is attached, else once its chunk lands, which the first press
   * loads. While it loads, only the last press is answered, so a double
   * click opens a panel once rather than opening and closing it. A failed
   * load or attach is reported; a failed load also shows the chunk's error
   * view, and after a failure that was no module's its Try again leaves the
   * next press to load the part again. A page left while the chunk loads
   * attaches nothing.
   *
   * @param attached - The part's holder.
   * @param load - Loads the part's component.
   * @param page - What the page hands the part, as its `page` input.
   * @param run - What the press does with the part.
   */
  #attach<T>(attached: TmSearchAttached<T>, load: () => Promise<Type<T>>, page: object, run: (part: T) => void): void {
    const part = attached.instance();
    if (part !== null) {
      run(part);
      return;
    }
    // A press is pending exactly while the chunk loads, so a later press only replaces it.
    const loading = attached.pending !== null;
    attached.pending = run;
    if (loading) {
      return;
    }
    // The app is not stable while the chunk loads, so a test or a server render waits for the part.
    const loaded = this.#pendingTasks.add();
    void load()
      .then(
        (type) => {
          if (this.#destroyRef.destroyed) {
            return;
          }
          const ref = this.panelsSlot().createComponent(type);
          try {
            ref.setInput('page', page);
            // The part's queries resolve before the first press reaches it.
            ref.changeDetectorRef.detectChanges();
          } catch (error) {
            ref.destroy();
            throw error;
          }
          attached.instance.set(ref.instance);
          attached.pending?.(ref.instance);
        },
        // A failed import shows the chunk's view, and leaves no part: a press after its Try again loads the chunk again.
        (error: unknown) => {
          this.ɵchunkFailed(error);
          throw error;
        },
      )
      // Reported, whether the import failed or the part's first render or the press did; only the import shows the view.
      .catch((error: unknown) => this.#telemetry.error(error, { area: 'tm.search' }))
      .finally(() => {
        attached.pending = null;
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
  private apply(transition: TmSearchTransition, source: TmSearchReadSource, history = transition.history, fromField = false): void {
    if (source !== 'typing') {
      this.#dropAnchor();
    }
    this.#source = source;
    this.state.set(transition.state);
    if (!fromField) {
      this.#syncField();
    }
    // --- The preferences the change writes ---
    const entity = this.descriptor().name;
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
    this.generation.update((generation) => generation + 1);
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
    const q = tmSearchText(text, this.descriptor().limits.maxSearchLength);
    const anchor = this.#anchor;
    if (anchor !== null && q === (anchor.query.q ?? '')) {
      this.#restore(anchor, fromField);
      return;
    }
    const state = this.state();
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
    this.apply(tmSearchUpdate(this.#setting(), state, { q: q === '' ? undefined : q }), 'typing', undefined, fromField);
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
    const key = this.key();
    const held = this.held();
    const answered = key !== null && held.failure === null && held.result?.key === key && !this.loading();
    const scroll = this.view() === 'tiles' ? (this.tilesView()?.scrollOffset() ?? null) : null;
    return { query: this.state().query, key, result: answered ? held.result : null, highlight: this.highlight(), scroll };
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
    this.apply(tmSearchApply(this.#setting(), this.state(), anchor.query), 'typing', undefined, fromField);
    // The restore is known by the rows it reads, not by the result object:
    // a re-read, or an anchor taken while a read ran, lands a new one.
    this.#restoring = untracked(this.key)?.canonical ?? null;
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
    const q = this.state().query.q ?? '';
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
      this.#reportOpen('pending', pending.newTab);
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
  #reportOpen(via: 'pointer' | 'keyboard' | 'link' | 'pending', newTab: boolean): void {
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
      mode: this.mode,
      scope: (this.mode === 'picker' ? this.#element.closest('.cdk-overlay-pane') : null) ?? this.#document,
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
    this.apply(tmSearchResize(this.#setting(), this.state(), from), 'load');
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
    // A picker's activation is its pick, or a multi-picker's toggle, which the picker page makes (spec 0030 §17).
    if (this.#picker !== null) {
      this.#picker.activate(id);
      return true;
    }
    const url = this.ɵcontext.url(id);
    if (url === null) {
      return false;
    }
    // A return highlights the row last opened (spec 0030 §7.2), in this tab or another.
    this.lastOpened = id;
    if (newTab) {
      this.#window?.open(url, '_blank', 'noopener');
    } else {
      // The page remembers itself, then opens the row with its way back (spec 0030 §4.4, §15.1).
      this.#returns?.open();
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
      this.#urls.preload(target.url);
    }
  }

  // ---------------------------------------------------------------------------
  // The page state, the tree's model and its memory
  // ---------------------------------------------------------------------------

  /**
   * Restores a return to the page from its snapshot: the selection whatever
   * the query's source, and a browse tree's expansion; and when the
   * snapshot's rows answer the resolved query (the return's rule decides),
   * those rows, the highlight and the tiles' offset, with no request, or
   * under a read when the page state says they are stale or they were read
   * in another order. Runs once, as the page initializes, before anything
   * reads the rows. A snapshot exists only once this tab's search code wrote
   * one, so the return's code and a tree's model are loaded by then.
   */
  #return(): void {
    const returns = this.#returnNow();
    const snapshot = untracked(this.#resolution).snapshot;
    if (returns === null || snapshot === null) {
      return;
    }
    this.selection.set(new Set(snapshot.selection));
    if (tmSearchIsTree(untracked(this.descriptor))) {
      this.#treeNow()?.restore(snapshot.expanded ?? null);
    }

    // --- The snapshot's rows, as the result of the resolved request's read, when they answer it ---
    const restored = returns.restore(snapshot);
    if (restored === null) {
      return;
    }
    const { result } = restored;
    this.restored = result;
    if (restored.stale) {
      // The rows show while a read refreshes them, and the read reports a restore.
      this.#source = 'restore';
    } else {
      this.#prefilled.set({ key: result.key, result, source: 'restore' });
    }
    this.#restoring = result.key.canonical;
    this.highlight.set(snapshot.highlight);
    this.#restoreScroll = snapshot.scroll ?? null;
  }

  /**
   * The page's side of the tab's page state, made the first time the page
   * asks once the return's code has loaded, in the page's injection context:
   * it remembers the page as it is left and before it opens a row. A
   * picker's advanced search has none, and neither has a page left before
   * the return's code loaded, whose next visit is then a first load.
   *
   * @returns The page's return, or `null` for none.
   */
  #returnNow(): ɵTmSearchReturn | null {
    const module = returnModule;
    if (this.#returns === null && module !== null && this.mode !== 'picker' && !this.#destroyRef.destroyed) {
      this.#returns = runInInjectionContext(this.#injector, () => new module.ɵTmSearchReturn(this as unknown as ɵTmSearchReturnHost));
    }
    return this.#returns;
  }

  /**
   * Loads the return's code beside a first read, once per tab; a failed load
   * leaves the pages remembering nothing.
   *
   * @returns Settles once the code has loaded or failed to.
   */
  async #loadReturn(): Promise<void> {
    if (returnModule === null && this.mode !== 'picker') {
      try {
        returnModule = await import('./tm-search-return');
      } catch (error: unknown) {
        this.#telemetry.error(error, { area: 'tm.search' });
        return;
      }
    }
    this.#returnNow();
  }

  /**
   * The tree's model, made the first time a tree entity's page asks once its
   * chunk has loaded, in the page's injection context. The page is the
   * model's host: the model reads the members its interface names.
   *
   * @returns The model, or `null` while its chunk has not loaded.
   */
  #treeNow(): ɵTmSearchTreeModel | null {
    const module = ɵtmSearchChunks.model;
    let tree = untracked(this.#tree);
    if (tree === null && module !== null) {
      tree = runInInjectionContext(this.#injector, () => new module.ɵTmSearchTreeModel(this as unknown as ɵTmSearchTreeHost));
      this.#tree.set(tree);
    }
    return tree;
  }

  /**
   * Loads the tree model's chunk, with the tree grid's beside it, once per
   * tab, and makes the page's model. The rows keep the list's skeleton until
   * both have landed, so the first load swaps once, to the tree grid's
   * skeleton of the same geometry. A chunk that fails to load fails the
   * read, which reports it, and shows the chunk's error view, whose Try
   * again may read again in place.
   *
   * @returns `null` once the model is made; the error when a chunk failed to load.
   */
  async #treeReady(): Promise<unknown> {
    try {
      if (ɵtmSearchChunks.model === null) {
        const [model, grid] = await ɵtmSearchChunks.tree();
        ɵtmSearchChunks.grid = grid.ɵTmSearchTreeGrid;
        ɵtmSearchChunks.model = model;
      }
    } catch (error: unknown) {
      this.ɵchunkFailed(error, () => this.#refresh());
      return error;
    }
    this.#treeNow();
    return null;
  }

  /**
   * The expansion a browse tree's next read names: the page's remembered
   * expansion, read where it is asked for, never tracked; a picker's own,
   * which it remembers nowhere; none for a flat entity.
   *
   * @returns The expanded ids, oldest first.
   */
  private remembered(): ReadonlySet<TmId> {
    if (!tmSearchIsTree(untracked(this.descriptor))) {
      return NO_IDS;
    }
    if (this.mode === 'picker') {
      return untracked(this.#tree)?.pickerExpanded ?? NO_IDS;
    }
    // The memory's service ships with the tree's code, which makes it. Before that code loads in this tab, the
    // stored expansion is the whole of it: no change of this tab's can be waiting to be written.
    const module = ɵtmSearchChunks.model;
    return module === null ? ɵtmStoredExpansion(this.#injector, this.from) : module.ɵtmSearchExpanded(this.#injector, this.from);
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
    if (tmSearchResolve(tmSearchQuiet(this.#setting()), this.#opening(navigation)).canonical === this.canonical()) {
      return;
    }
    const resolution = tmSearchResolve(this.#setting(), this.#opening(navigation));
    // Another query from the address ends the run of text changes and any pending Enter, and shows its text.
    this.#dropAnchor();
    this.disarm();
    this.#source = 'load';
    this.state.set(resolution.state);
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
    return navigation !== null && tmPageStateKey(this.#router.serializeUrl(navigation.finalUrl ?? navigation.extractedUrl)) !== this.from;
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
    // A list's own entries keep the drill it came from, for the crumb and the chips after a reload too. The entry before a
    // pushed one is the list's, not the source page, so it says there is no stepping back to it (spec 0034 §8.2).
    const drill = this.#drillState();
    const replaceUrl = history === 'replace';
    void this.#router.navigateByUrl(canonical, { replaceUrl, ...(drill !== null && { state: { tmDrill: replaceUrl ? drill : { ...drill, back: false } } }) });
  }

  /**
   * The drill state the history entry carries in a drill-through list: the
   * page the drill came from, which its crumb returns to, the report it
   * came from, and `back: false` on an entry the list pushed, whose entry
   * before is not the source page.
   *
   * @returns The state, or `null` outside a list or for an entry with none.
   */
  #drillState(): { readonly fromUrl: string; readonly fromTitle: string; readonly from?: TmJson; readonly back?: unknown } | null {
    // The entry's `tmDrill` (spec 0034 §8.2).
    const entry = this.mode === 'list' ? (this.#location.getState() as { readonly tmDrill?: unknown } | null) : null;
    const drill = entry?.tmDrill as { readonly fromUrl?: unknown; readonly fromTitle?: unknown } | undefined;
    // Only an app path returns: a single "/" with no backslash or control character after it, since a
    // browser reads a backslash as "/" and drops a tab or a newline, either of which could make a URL that
    // leaves the app.
    return typeof drill?.fromUrl === 'string' && /^\/(?!\/)[^\\\p{Cc}]*$/u.test(drill.fromUrl) && typeof drill.fromTitle === 'string' && drill.fromTitle
      ? (drill as { readonly fromUrl: string; readonly fromTitle: string })
      : null;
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
      this.#localized.set(prefilled.result.localized ? key : null);
      return prefilled.result;
    }
    const descriptor = untracked(this.descriptor);
    // A tree entity's model loads beside its read, so the rows show once both have landed; the return's code loads
    // beside the first read too, and the rows wait for it as well, so a row opened as soon as they land is remembered:
    // a read can land before the code does.
    const tree = tmSearchIsTree(descriptor) ? this.#treeReady() : null;
    const returning = this.#loadReturn();
    try {
      const wire = await this.#api.read<TmSearchWire>(key.request.route, key.request.body, { signal });
      await returning;
      const missing = await tree;
      if (missing !== null && missing !== undefined) {
        throw missing;
      }
      const { total, capped } = tmSearchTotal(key.request, wire);
      // A details page opened from these rows renders its title at once.
      this.#names.remember(descriptor.name, wire.rows);
      this.#time(key, started, wire.rows.rows.length === 0 ? 'empty' : 'ok');
      untracked(this.#tree)?.timeRead(key.request, performance.now() - started);
      const localized = wire.localized === true;
      const result: TmSearchResult = { ok: true, key, set: wire.rows, ancestors: wire.ancestors ?? null, total, capped, localized };
      this.#localized.set(localized ? key : null);
      this.fetched.add(result);
      return result;
    } catch (caught) {
      // A tree's failure shows once its model has loaded, which says what a too-large tree shows instead.
      await tree;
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
   * The state of a result with no rows: no visible roots when the user may
   * read only some rows of a browse tree, no data when nothing narrows the
   * query and inactive rows are excluded, else no matches with the way out
   * it offers.
   *
   * @param key - The key of the read the result answered.
   * @returns The state.
   */
  #emptyState(key: TmSearchReadKey): TmSearchRegionState {
    // Nothing narrows a browse tree, so only the user's grant can hide its rows; the cached access summary says so (spec 0030 §5.3).
    if (key.request.tree === 'browse' && this.#permissions.filtered(this.descriptor().name, 'Read')()) {
      return { kind: 'no-roots' };
    }
    const query = answered(key);
    const filtered = query.columnFilters !== undefined || query.filter !== undefined || query.custom !== undefined;
    if (!filtered && query.q === undefined && query.inactive !== true) {
      const create = this.create();
      return {
        kind: 'no-data',
        create: create !== null && create.reason === null ? { href: create.href, label: create.label } : null,
        // What the tab's, else the entity's, declaration says of where its rows come from, else the generic invitation to add one.
        messageKey: tmSearchEffective(this.#setting(), query).tab?.emptyKey ?? this.#declared().emptyKey ?? 'tm.search.noDataMessage',
      };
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
    return tmSearchRefusedState(key.request, this.mode, error) ?? { kind: 'error', error, entity: this.descriptor().name };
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
    if (held.failure !== null && held.failure !== previous.failure && tmSearchDiagnose(held.failure.key.request, this.mode, held.failure.error)?.state === 'invalid-code') {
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
   * Reports each drop of a plan once per shown columns: a tile path, a
   * tree key or an owner's key under the declaration, a column under the
   * columns' source.
   *
   * @param plan - The plan.
   * @param columns - The shown columns it was built for.
   */
  #reportDrops(plan: TmSelectPlan, columns: unknown): void {
    if (this.#reported.columns !== columns) {
      this.#reported = { columns, drops: new Set() };
    }
    const setting = this.#setting();
    const extra = new Set(tmSearchExtraPaths(setting));
    const from = this.state().columnsFrom;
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

  /** Registers the page's context, which replaces the route host's default one; a picker's is an overlay above the page beneath. */
  #publish(): void {
    const { ɵtemplate } = this.#data;
    const template =
      ɵtemplate === undefined
        ? '/:t/:segment'
        : this.mode === 'list' || this.#segment === undefined
          ? ɵtemplate
          : ɵtemplate.replace(':segment', this.#segment);
    this.#contexts.register(
      {
        kind: 'search',
        entity: this.descriptor().name,
        routeTemplate: template,
        // A picker's is an overlay above the page beneath, under the picker's own template.
        ...this.#picker?.context,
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

  /**
   * The page context's state: the query, the view, the list choice and the
   * selection; on a drill-through list, also the report the drill came
   * from, by its id or key, `null` from a bare link or an inline report.
   */
  #contextState(): TmJson {
    const setting = this.#setting();
    const query = this.state().query;
    const effective = tmSearchEffective(setting, query);
    const selection = [...this.selection()];
    return {
      query: query as unknown as TmJsonObject,
      view: effective.view,
      list: tmSearchIsTree(setting.descriptor) && !effective.tree,
      selectedIds: selection.slice(0, CONTEXT_SELECTED_IDS),
      selectedCount: selection.length,
      // A drill-through list's `from` (spec 0034 §13): the id or key the report's drill row wrote to the
      // entry's `tmDrill`, an in-app value like the rest of the entry's state.
      ...(this.mode === 'list' && { from: this.#drill?.from ?? null }),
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
    const failure = this.held().failure;
    return failure === null ? [] : tmSearchContextErrors(failure.key.request, this.mode, failure.error);
  }

  /** Registers the host's own page actions and the declaration's. */
  #register(): void {
    const actions = this.#actions;
    const destroyRef = this.#destroyRef;
    const done: TmActionResult = { outcome: 'done' };

    // --- Create, when the entity creates from this page ---
    const create = untracked(this.create);
    if (create !== null) {
      const entity = this.descriptor().name;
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
        invoke: async (args) => {
          this.#update((await argsChunk()).ɵtmSearchQueryPatch(args));
          return done;
        },
      },
      destroyRef,
    );
    actions.register(
      {
        id: 'search.set-columns',
        labelKey: 'tm.search.setColumns',
        params: COLUMNS_PARAMS,
        invoke: async (args) => {
          // Each entry reads as a stored preference's does: a declared expression keeps its label and type.
          const columns = (await argsChunk()).ɵtmSearchColumnsArgs(args);
          if (columns.length > 0) {
            this.#setColumns(tmSearchColumnsFromPreference(this.#declaration(), columns));
          }
          return done;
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

    // --- The declaration's page actions, each keeping its own id and group; the selection bar registers those over the
    // selection, and a picker has none ---
    for (const declared of untracked(this.#declared).pageActions ?? []) {
      if (declared.selection !== true && this.mode !== 'picker') {
        this.#registerDeclared(declared);
      }
    }
  }

  /**
   * Registers one of the declaration's page actions that does not act on
   * the selection: shown while its permission holds, and run in the host's
   * injection context with the page's context, through the server's warnings
   * and with the run's API error presented, as an action over the selection
   * is.
   *
   * @param declared - The declared action.
   */
  #registerDeclared(declared: TmSearchPageActionDeclaration): void {
    const permitted = declared.requires === undefined ? signal(true).asReadonly() : this.#permissions.can(declared.requires[0], declared.requires[1]);
    this.#actions.register(
      {
        id: declared.id,
        labelKey: declared.labelKey,
        ...(declared.icon !== undefined && { icon: declared.icon }),
        group: declared.group ?? 'primary',
        ...(declared.order !== undefined && { order: declared.order }),
        destructive: declared.destructive === true,
        ...(declared.confirm !== undefined && { confirm: declared.confirm }),
        enabled: permitted,
        invoke: async () => {
          try {
            // A warning the user confirms runs the action again with its key; a decline changes nothing (spec 0031 §9.3).
            const answer = await this.#injector.get(TmConfirmations).run(
              async ({ confirmations }) => {
                await runInInjectionContext(this.#injector, () => declared.run(this.ɵcontext, [], confirmations));
                return true;
              },
              { entity: untracked(this.descriptor).name },
            );
            return { outcome: answer ? 'done' : 'cancelled' };
          } catch (error) {
            // The dispatcher leaves an API error to the action (spec 0026 §9.5): the error presenter shows it, and the
            // rows stay as they are. Anything else is a fault the dispatcher reports.
            if (!(error instanceof TmApiError)) {
              throw error;
            }
            void this.#presentFailure(error);
            return { outcome: 'failed', error };
          }
        },
      },
      this.#destroyRef,
    );
  }

  /**
   * Shows a declared page action's failure through the error presenter,
   * loaded on first use.
   *
   * @param error - The failure.
   */
  async #presentFailure(error: TmApiError): Promise<void> {
    const { TmErrorPresenter } = await import('@tellma/core/errors');
    await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: untracked(this.descriptor).name });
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

