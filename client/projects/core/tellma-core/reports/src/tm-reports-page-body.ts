// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { ChangeDetectionStrategy, Component, computed, inject, Injector, type Signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TmEntities, type TmLocalization, type TmPlanRow, TmPermissions, TmUrls, type TmColumnPlan, type TmId } from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import { TmErrorPresenter, TmErrorState, type TmErrorView } from '@tellma/core/errors';
import { injectTmSearch } from '@tellma/core/search';
import { TmLauncher } from '@tellma/core/shell';
import { TmAvatar } from '@tellma/core-ui/avatar';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmButton } from '@tellma/core-ui/button';
import type { TmRowId } from '@tellma/core-ui/contracts';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmGrid, TmGridColumn, TmGridDisplayDef, TmGridEmptyDef, TmGridLoadingDef, type TmGridRowActivation, type TmGridSort } from '@tellma/core-ui/grid';
import { TmIcon, TmIconRegistry, type TmIconSource } from '@tellma/core-ui/icon';
import { TmRelativeTime } from '@tellma/core-ui/relative-time';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import ChartColumn from 'lucide/dist/esm/icons/chart-column.mjs';
import Grid3x3 from 'lucide/dist/esm/icons/grid-3x3.mjs';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import SearchX from 'lucide/dist/esm/icons/search-x.mjs';
import Sigma from 'lucide/dist/esm/icons/sigma.mjs';

import { ɵtmReportsPageStrings } from './tm-reports-page-strings';

// The reports page's results region (spec 0034 §11), the core.Report search
// page's `search` hatch. The search host keeps the header with its tabs,
// search, filters and New report, the bulk bar and the pager, and reads
// `reports/query`, so the page lists stored reports only. This region shows
// the host's rows in a grid of fixed columns (the title with its kind's
// icon, its link and the Standard badge; the kind; the root's plural label;
// the owner's avatar and name; the last change, relative), the tabs' empty
// states, and the line that sends the user to the launcher for the built-in
// reports.

/** The kinds' icons. */
const KIND_ICONS: Readonly<Record<string, string>> = { List: 'list', Summary: 'sigma', Pivot: 'grid-3x3', Chart: 'chart-column' };

/** The glyphs the region draws that the app may not have registered. */
const ICONS: Readonly<Record<string, TmIconSource>> = {
  'chart-column': ChartColumn,
  'grid-3x3': Grid3x3,
  inbox: Inbox,
  list: List,
  'search-x': SearchX,
  sigma: Sigma,
};

/** The skeleton rows of the first load, as the search page draws them. */
const SKELETON_ROWS = Array.from({ length: 12 }, (_, index) => index);

/** The empty state the region shows. */
interface TmReportsEmpty {
  /** Its icon. */
  readonly icon: string;
  /** Its heading. */
  readonly heading: string;
  /** Its line; empty for none. */
  readonly message: string;
  /** Its action. */
  readonly action: 'new' | 'clear-filters' | 'clear-search' | null;
}

/**
 * The reports page's results: the stored reports in fixed columns, the
 * tabs' empty states and the launcher line. Internal: `TmReportsPage`
 * defers it.
 */
@Component({
  selector: 'tm-reports-page-body',
  imports: [
    RouterLink,
    TmAvatar,
    TmBadge,
    TmButton,
    TmEmptyState,
    TmErrorState,
    TmGrid,
    TmGridColumn,
    TmGridDisplayDef,
    TmGridEmptyDef,
    TmGridLoadingDef,
    TmIcon,
    TmRelativeTime,
    TmSkeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-reports-page-body' },
  styles: `
    .tm-reports-page-body {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-block-size: 0;
      gap: var(--space-2);
    }

    .tm-reports-page-body__grid {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    .tm-reports-page-body__title,
    .tm-reports-page-body__owner {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-reports-page-body__title a {
      overflow: hidden;
      text-overflow: ellipsis;
      color: inherit;
    }

    .tm-reports-page-body__state {
      padding: var(--space-6) var(--space-4);
    }

    .tm-reports-page-body__skeleton {
      display: grid;
      gap: var(--space-3);
      padding: var(--space-3) var(--space-4);
    }

    .tm-reports-page-body__launcher {
      margin: 0;
      padding-inline: var(--space-4);
      color: var(--text-secondary);
    }
  `,
  template: `
    <tm-grid
      class="tm-reports-page-body__grid"
      gridId="tm.reports"
      [data]="search.rows()"
      [rowId]="rowId"
      [loading]="firstLoad()"
      [rowHeaders]="false"
      rowActivation="row"
      selectable
      [selectedIds]="search.selection()"
      (selectedIdsChange)="selected($event)"
      [activeRowId]="search.highlight()"
      (activeRowIdChange)="highlight($event)"
      [orderBy]="sort()"
      (orderByChange)="orderBy($event)"
      (rowActivate)="activate($event)"
    >
      <!-- Title: the kind's icon, the report's link and, for a report with no owner, Standard -->
      <tm-grid-column key="Title" [header]="header('Title')" [value]="valueOf('Title')" [readonly]="true" [width]="320" sortable>
        <ng-template tmGridDisplay let-row="row">
          <span class="tm-reports-page-body__title" data-tm-title>
            <tm-icon [name]="kindIcon(row)" size="md" />
            @if (urlOf(row); as url) {
              <a tabindex="-1" [routerLink]="url">{{ text(row, 'Title') }}</a>
            } @else {
              {{ text(row, 'Title') }}
            }
            @if (standard(row)) {
              <tm-badge tone="neutral" data-tm-standard>{{ standardText() }}</tm-badge>
            }
          </span>
        </ng-template>
      </tm-grid-column>
      <!-- Kind -->
      <tm-grid-column key="Kind" [header]="header('Kind')" [value]="valueOf('Kind')" [readonly]="true" [width]="120" sortable>
        <ng-template tmGridDisplay let-row="row">{{ text(row, 'Kind') }}</ng-template>
      </tm-grid-column>
      <!-- Root: the plural label of the entity the report reads -->
      <tm-grid-column key="Root" [header]="header('Root')" [value]="valueOf('Root')" [readonly]="true" [width]="200">
        <ng-template tmGridDisplay let-row="row">{{ rootLabel(row) }}</ng-template>
      </tm-grid-column>
      <!-- Owner: the avatar and name; a dash for a standard report -->
      <tm-grid-column key="Owner" [header]="header('Owner')" [value]="valueOf('Owner')" [readonly]="true" [width]="200">
        <ng-template tmGridDisplay let-row="row">
          @if (standard(row)) {
            <span aria-hidden="true">—</span>
          } @else {
            <span class="tm-reports-page-body__owner">
              <tm-avatar size="xs" decorative [name]="text(row, 'Owner')" [colorKey]="ownerKey(row)" />
              {{ text(row, 'Owner') }}
            </span>
          }
        </ng-template>
      </tm-grid-column>
      <!-- Modified, relative to now -->
      <tm-grid-column key="ModifiedAt" [header]="header('ModifiedAt')" [value]="valueOf('ModifiedAt')" [readonly]="true" [width]="140" sortable>
        <ng-template tmGridDisplay let-row="row">
          @if (modifiedAt(row); as at) {
            <tm-relative-time [value]="at" />
          }
        </ng-template>
      </tm-grid-column>

      <!-- The first load: skeleton rows under the header -->
      <div *tmGridLoading class="tm-reports-page-body__skeleton" data-tm-skeleton>
        @for (row of skeletonRows; track row) {
          <tm-skeleton />
        }
      </div>

      <!-- No rows: the failure, else the tab's empty state, with the launcher line -->
      <div *tmGridEmpty class="tm-reports-page-body__state">
        @if (failure(); as view) {
          <tm-error-state size="panel" [view]="view" (retry)="search.refresh()" />
        } @else if (empty(); as state) {
          <tm-empty-state size="panel" live="polite" [icon]="state.icon" [heading]="state.heading" [attr.data-state]="state.action ?? 'empty'">
            @if (state.message) {
              <p>{{ state.message }}</p>
            }
            @switch (state.action) {
              @case ('new') {
                <button tmButton type="button" data-tm-new (click)="create()">{{ newText() }}</button>
              }
              @case ('clear-filters') {
                <button tmButton type="button" (click)="clear('filters')">{{ clearFiltersText() }}</button>
              }
              @case ('clear-search') {
                <button tmButton type="button" (click)="clear('search')">{{ clearSearchText() }}</button>
              }
            }
            <p>
              <button tmButton type="button" variant="ghost" data-tm-launcher (click)="launcher()">{{ launcherText() }}</button>
            </p>
          </tm-empty-state>
        }
      </div>
    </tm-grid>

    <!-- The launcher line under the rows -->
    @if (search.rows().length > 0) {
      <p class="tm-reports-page-body__launcher">
        <button tmButton type="button" variant="ghost" size="sm" data-tm-launcher (click)="launcher()">{{ launcherText() }}</button>
      </p>
    }
  `,
})
export class ɵTmReportsPageBody {
  /** The search page's context. */
  protected readonly search = injectTmSearch();

  readonly #injector = inject(Injector);
  readonly #entities = inject(TmEntities);
  readonly #formats = inject(TmFormats);
  readonly #permissions = inject(TmPermissions);
  readonly #presenter = inject(TmErrorPresenter);
  readonly #router = inject(Router);
  readonly #urls = inject(TmUrls);
  readonly #localization: TmLocalization = ɵtmReportsPageStrings(this.#injector);

  /** The skeleton rows. */
  protected readonly skeletonRows = SKELETON_ROWS;

  /** A row's identity: its id. */
  protected readonly rowId = (row: TmPlanRow): TmId => row.id;

  /** "Standard". */
  protected readonly standardText = this.#localization.ɵtext('tm.reportList.standard');

  /** "New report". */
  protected readonly newText = this.#localization.ɵtext('tm.reportList.empty.newReport');

  /** The launcher line. */
  protected readonly launcherText = this.#localization.ɵtext('tm.reportList.launcher');

  /** The search page's "Clear filters". */
  protected readonly clearFiltersText = this.#localization.ɵtext('tm.search.clearFilters');

  /** The search page's "Clear search". */
  protected readonly clearSearchText = this.#localization.ɵtext('tm.search.clearSearch');

  /** The shown columns by key. */
  readonly #columns: Signal<ReadonlyMap<string, TmColumnPlan>> = computed(() => new Map(this.search.plan().columns.map((column) => [column.key, column])));

  /** Whether the first read runs with no rows held. */
  protected readonly firstLoad: Signal<boolean> = computed(() => this.search.status() === 'loading' && this.search.rows().length === 0);

  /** The order the grid shows: the query's, when it sorts by one of the columns. */
  protected readonly sort: Signal<TmGridSort | null> = computed(() => {
    const order = this.search.query().order;
    if (order === undefined) {
      return null;
    }
    const desc = order.endsWith(':desc');
    const key = desc ? order.slice(0, -5) : order;
    return this.#columns().has(key) ? { key, direction: desc ? 'desc' : 'asc' } : null;
  });

  /** The failed read's view; `null` after a read that succeeded. */
  protected readonly failure: Signal<TmErrorView | null> = computed(() => {
    const error = this.search.error();
    return error === null ? null : this.#presenter.describe(error, { kind: 'read', entity: 'core.Report' });
  });

  /** The empty state: no matches for a narrowed query, else the tab's own. */
  protected readonly empty: Signal<TmReportsEmpty | null> = computed(() => {
    if (this.search.status() === 'loading') {
      return null;
    }
    const query = this.search.query();
    const filtered =
      (query.filter ?? '') !== '' || Object.keys(query.columnFilters ?? {}).length > 0 || Object.keys(query.custom ?? {}).length > 0;
    if (filtered || (query.q ?? '') !== '') {
      return {
        icon: 'search-x',
        heading: this.#localization.ɵtext('tm.search.noMatches')(),
        message: this.#localization.ɵtext('tm.search.noMatchesMessage')(),
        action: filtered ? 'clear-filters' : 'clear-search',
      };
    }
    switch (query.tab) {
      case 'mine':
        return {
          icon: 'inbox',
          heading: this.#localization.ɵtext('tm.reportList.empty.mine')(),
          message: '',
          action: this.#permissions.allows('core.Report', 'save')() ? 'new' : null,
        };
      case 'shared':
        return { icon: 'inbox', heading: this.#localization.ɵtext('tm.reportList.empty.shared')(), message: '', action: null };
      default:
        return { icon: 'inbox', heading: this.#localization.ɵtext('tm.reportList.empty.all')(), message: '', action: null };
    }
  });

  /** Registers the glyphs the region draws that the app has not registered. */
  constructor() {
    const registry = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined);
    if (missing.length > 0) {
      registry.register(Object.fromEntries(missing));
    }
  }

  /**
   * A column's header: its label, as the plan names it.
   *
   * @param key - The column's key.
   * @returns The header.
   */
  protected header(key: string): string {
    return this.#columns().get(key)?.label() ?? '';
  }

  /**
   * A column's cell value, by which the grid sorts and copies.
   *
   * @param key - The column's key.
   * @returns The reader.
   */
  protected valueOf(key: string): (row: unknown) => unknown {
    return (value) => {
      // The grid's rows are the search page's.
      const row = value as TmPlanRow;
      const column = this.#columns().get(key);
      return column === undefined ? row.get(key) : column.value(row);
    };
  }

  /**
   * A cell's text, as the search page formats it.
   *
   * @param row - The row.
   * @param key - The column's key.
   * @returns The text.
   */
  protected text(row: unknown, key: string): string {
    const column = this.#columns().get(key);
    return column === undefined ? '' : this.#formats.cell(column, row as TmPlanRow);
  }

  /**
   * The URL a row's title links to.
   *
   * @param row - The row.
   * @returns The URL; `null` when the row has none.
   */
  protected urlOf(row: unknown): string | null {
    return this.search.url((row as TmPlanRow).id);
  }

  /**
   * The icon of a row's kind.
   *
   * @param row - The row.
   * @returns The icon's name.
   */
  protected kindIcon(row: unknown): string {
    return KIND_ICONS[String(this.valueOf('Kind')(row))] ?? 'list';
  }

  /**
   * Whether a row is a standard report: it has no owner.
   *
   * @param row - The row.
   * @returns Whether it is.
   */
  protected standard(row: unknown): boolean {
    const owner = this.valueOf('Owner')(row);
    return owner === null || owner === undefined;
  }

  /**
   * The owner's avatar colour key, the user's record key.
   *
   * @param row - The row.
   * @returns The key.
   */
  protected ownerKey(row: unknown): string {
    return `core.User:${String(this.valueOf('Owner')(row))}`;
  }

  /**
   * The plural label of the entity a row's report reads.
   *
   * @param row - The row.
   * @returns The label; the raw name of an entity the app does not know.
   */
  protected rootLabel(row: unknown): string {
    const root = this.valueOf('Root')(row);
    if (typeof root !== 'string' || root === '') {
      return '';
    }
    return this.#entities.summary(root) === undefined ? root : this.#entities.label(root, true)();
  }

  /**
   * A row's last change, as an instant's text.
   *
   * @param row - The row.
   * @returns The instant; `null` for none.
   */
  protected modifiedAt(row: unknown): string | null {
    const value = this.valueOf('ModifiedAt')(row);
    return typeof value === 'string' && value !== '' ? value : null;
  }

  /**
   * Follows the grid's highlighted row.
   *
   * @param id - The row's id; `null` for none.
   */
  protected highlight(id: TmRowId | null): void {
    this.search.highlight.set(id as TmId | null);
  }

  /**
   * Follows the grid's selection.
   *
   * @param ids - The selected rows' ids.
   */
  protected selected(ids: ReadonlySet<string | number>): void {
    // The grid holds the rows' ids as the rows gave them.
    this.search.select(ids as ReadonlySet<TmId>, 'replace');
  }

  /**
   * Follows the grid's order.
   *
   * @param sort - The order; `null` for the default.
   */
  protected orderBy(sort: TmGridSort | null): void {
    this.search.update({ order: sort === null ? undefined : sort.direction === 'desc' ? `${sort.key}:desc` : sort.key });
  }

  /**
   * Opens an activated row's report.
   *
   * @param activation - The activation.
   */
  protected activate(activation: TmGridRowActivation<TmPlanRow>): void {
    this.search.open(activation.row.id, { newTab: activation.newTab });
  }

  /**
   * Clears the filters or the search text.
   *
   * @param what - Which.
   */
  protected clear(what: 'filters' | 'search'): void {
    this.search.update(what === 'filters' ? { filter: undefined, columnFilters: undefined, custom: undefined } : { q: undefined });
  }

  /** Opens the new report page. */
  protected create(): void {
    void this.#router.navigateByUrl(this.#urls.create('core.Report'));
  }

  /** Opens the launcher, where the built-in reports are. */
  protected launcher(): void {
    this.#injector.get(TmLauncher).show('link');
  }
}
