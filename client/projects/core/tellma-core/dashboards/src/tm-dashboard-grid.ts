// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  forwardRef,
  inject,
  Injector,
  input,
  runInInjectionContext,
  signal,
  viewChildren,
  type Signal,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  TM_APP_DECLARATIONS,
  TmEntities,
  TmLocalization,
  TmPermissions,
  TmUrls,
  ɵtmRoutedTenant,
  type TmDashboardParameter,
  type TmDashboardView,
  type TmDashboardWidgetModel,
  type TmReportArgs,
  type TmSecurableRef,
  type TmTenantUrls,
  type TmTextSlots,
  type TmWidgetDefinition,
  type TmWidgetTypeDeclaration,
} from '@tellma/core';
import { TmAttention } from '@tellma/core/attention';

import { ɵTM_DASHBOARD, type TmHeldTile, type TmTileReport } from './tm-dashboard-context';
import { ɵtmWidgetInvalid } from './tm-dashboard-model';
import { tmPrepareDashboards } from './tm-dashboard-setup';
import { TmDashboardTile, type TmTileModel, type TmTileView } from './tm-dashboard-tile';
import { tmTileList } from './tm-list-tiles';
import { tmPackDashboard, type TmPlacement } from './tm-pack-dashboard';
import type { TmWidgetTick } from './tm-widget-context';

// The dashboard grid (spec 0035 §8): a 12-column grid of fixed 30 px rows
// that keeps the stored positions from 768 px of its own width up and
// stacks the tiles in one column below it. Each widget's type resolves
// against the app's declarations: a type no declaration knows renders "not
// available", and one whose permission the user lacks is denied, hidden by
// default so the rows close over it, or shown with its lock. A report
// widget resolves its report too (§6.2, §9.1): a stored one from the
// dashboard's `view`, which names the permission a denied tile lacks and
// the report's title and parameters; a coded one from the app's coded
// reports, whose securable the user must hold. The tiles render in reading
// order, which is the DOM order, so Tab, screen readers and the narrow
// layout share one order. The geometry is the global stylesheet's, which
// the home skeleton shares. Each tile's state, with the time its body last
// reported, is the grid's `tiles`, which a page's context reads;
// `refreshAll` asks every tile's body to read again, clearing what it shows
// first. A tile with a refresh interval brings the scheduler's chunk (§11.1).

/** One tile's state, for the page context: in reading order. */
export interface TmTileState {
  /** The tile's key. */
  readonly key: string;
  /** The tile's title. */
  readonly title: string;
  /** When the server computed the tile's numbers; `null` before a result, and for a body that never reports a run. */
  readonly executedAt: string | null;
  /** What the tile shows: its body's reported run, else the tile's own state. */
  readonly status: 'idle' | 'loading' | 'ready' | 'waiting' | 'denied' | 'unavailable' | 'error';
  /** Whether a run failed over the numbers shown, which stay until the next success. */
  readonly stale: boolean;
}

/** A tile with its place, in reading order. */
interface TmGridTile {
  /** What the tile shows. */
  readonly tile: TmTileModel;
  /** Where it sits. */
  readonly placement: TmPlacement;
}

/** A tile's body state as the page context names it, before its body reports a run. */
const STATUS: Readonly<Record<TmTileView, TmTileState['status']>> = {
  loading: 'loading',
  ready: 'ready',
  error: 'error',
  denied: 'denied',
  unavailable: 'unavailable',
};

/**
 * A grid of dashboard widgets. Each widget's type renders its body inside
 * its tile; the grid lays the tiles out in both layouts once per widget set,
 * so a resize runs no script.
 *
 * @example
 * ```html
 * <tm-dashboard-grid [widgets]="widgets" label="Your work" />
 * ```
 */
@Component({
  selector: 'tm-dashboard-grid',
  imports: [TmDashboardTile],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: ɵTM_DASHBOARD, useExisting: forwardRef(() => TmDashboardGrid) }],
  template: `
    <!-- The tiles in reading order, each placed by its own custom properties. -->
    @for (entry of layout(); track entry.tile.key) {
      <tm-dashboard-tile
        [tile]="entry.tile"
        [placement]="entry.placement"
        [parameters]="parameters()"
        [presenting]="presenting()"
        [mode]="mode()"
        [tick]="tick()"
      />
    }
  `,
  host: {
    class: 'tm-dashboard-grid',
    role: 'region',
    '[attr.aria-label]': 'label()',
  },
})
export class TmDashboardGrid {
  readonly #l10n = inject(TmLocalization);
  readonly #permissions = inject(TmPermissions);
  readonly #attention = inject(TmAttention);
  readonly #entities = inject(TmEntities);
  readonly #declarations = inject(TM_APP_DECLARATIONS);

  /**
   * The grid's own tenant's URL builders: the app may navigate out of the
   * tenant while the grid still shows, and its layout, which builds the
   * lists' "View all" links, may run again before it goes. A grid keeps the
   * tenant of the URL it was created on; one created outside a tenant builds
   * into the routed tenant.
   */
  readonly #urls: TmTenantUrls = ((urls: TmUrls, tenant: number | null): TmTenantUrls =>
    tenant === null ? urls : urls.forTenant(tenant))(inject(TmUrls), ɵtmRoutedTenant(inject(Router).url));

  /** The app's widget type declarations, by key. */
  readonly #types: ReadonlyMap<string, TmWidgetTypeDeclaration> = new Map(this.#declarations.widgets.map((declaration) => [declaration.key, declaration]));

  /** The widgets to lay out, in any order. */
  readonly widgets = input.required<readonly TmDashboardWidgetModel[]>();

  /** The region's accessible name. */
  readonly label = input.required<string>();

  /** Whether a tile whose permission the user lacks shows its lock, or leaves the grid; default `'hide'`. */
  readonly denied = input<'show' | 'hide'>('hide');

  /** The dashboard's supplied arguments, which every tile's body reads; default none. */
  readonly parameters = input<TmReportArgs>({});

  /** The stored dashboard's parameters, which feed its report tiles; default none. */
  readonly dashboardParameters = input<readonly TmDashboardParameter[]>([]);

  /** The stored dashboard's id, which its report tiles' runs send; absent on a code-defined grid. */
  readonly dashboardId = input<number | undefined>(undefined);

  /** How often a tile with no interval of its own refreshes, in minutes; default `null`, never. */
  readonly refreshMinutes = input<number | null>(null);

  /** The stored dashboard's `view` extra; absent, only the client's own checks deny a tile. */
  readonly view = input<TmDashboardView | undefined>(undefined);

  /** Whether the dashboard is presented, which shows no tile menu and turns drill-through off; default `false`. */
  readonly presenting = input(false);

  /** Whether the dashboard is viewed or edited, which the bodies read; editing pauses the refreshes. Default `'view'`. */
  readonly mode = input<'view' | 'edit'>('view');

  /** What a return to the page restores, by tile key: each report tile's result and view, shown at once. */
  readonly held = input<Readonly<Record<string, TmHeldTile>>>({});

  /** The refresh every tile's body last received from the grid. */
  protected readonly tick = signal<TmWidgetTick>({ generation: 0, clear: false, background: false });

  /** The tiles, in reading order, with their places. */
  protected readonly layout: Signal<readonly TmGridTile[]> = computed(() => {
    // --- Each widget's type: its body, its header and its access; the editor's resolver keeps in step ---
    const tiles = new Map<string, TmTileModel>();
    const shown: TmDashboardWidgetModel[] = [];
    for (const widget of this.widgets()) {
      const declaration = this.#types.get(widget.type) as (TmWidgetTypeDeclaration & Partial<TmWidgetDefinition>) | undefined;
      const resolved = widget.type === 'core.report' ? this.#report(widget) : null;
      const denied = resolved?.denied ?? this.#lacks(declaration?.requires);
      if (denied !== null && this.denied() === 'hide') {
        continue;
      }
      // A list type shows its description only in edit mode, which the grid does not have yet.
      const list = tmTileList(widget.type, this.#attention, this.#urls, this.#entities);
      tiles.set(widget.key, {
        key: widget.key,
        type: widget.type,
        title: this.#text(widget.title, widget.titleKey) ?? resolved?.title ?? this.#text(undefined, declaration?.labelKey) ?? widget.type,
        description: list === null ? this.#text(widget.description, widget.descriptionKey) : null,
        // A widget whose settings do not parse, and a report widget whose report is unknown, are not available.
        component: ɵtmWidgetInvalid(widget) || resolved?.report === null ? undefined : declaration?.component,
        denied,
        status: declaration?.status === true,
        list,
        size: { w: widget.w, h: widget.h },
        settings: widget.settings ?? null,
        report: resolved?.report ?? null,
        refreshMinutes: widget.refreshMinutes ?? this.refreshMinutes(),
      });
      shown.push(widget);
    }

    // --- Both layouts at once, in reading order ---
    return tmPackDashboard(shown).map((placement) => ({ tile: tiles.get(placement.key)!, placement }));
  });

  /** The tiles' rendered components, in reading order. Internal: the dashboard page reads its report tiles' results and holds them for a return. */
  readonly ɵtileViews = viewChildren(TmDashboardTile);

  /** Each laid-out tile's state, in reading order: a tile not yet rendered is loading; a hidden one is absent. */
  readonly tiles: Signal<readonly TmTileState[]> = computed(() => {
    // Every tile the grid laid out reports, so a reader waiting on them all
    // waits on the visible tiles only, and a tile still rendering reads as
    // loading rather than missing.
    const views = new Map(this.ɵtileViews().map((view) => [view.tile().key, view]));
    return this.layout().map(({ tile }) => {
      const view = views.get(tile.key);
      return {
        key: tile.key,
        title: tile.title,
        executedAt: view?.executedAt() ?? null,
        status: view === undefined ? 'loading' : (view.run()?.status ?? STATUS[view.view()]),
        stale: view?.ɵstale() ?? false,
      };
    });
  });

  /** Registers the entry point's strings and icons, and loads the scheduler once a tile refreshes on its own. */
  constructor() {
    tmPrepareDashboards();
    const injector = inject(Injector);
    let scheduled = false;
    effect(() => {
      if (!scheduled && this.layout().some(({ tile }) => tile.refreshMinutes !== null)) {
        scheduled = true;
        // The scheduler's chunk (spec 0035 §11.1): one timer to the earliest due tile.
        void import('./tm-dashboard-scheduler').then(({ ɵtmScheduleTiles }) =>
          runInInjectionContext(injector, () =>
            ɵtmScheduleTiles({
              tiles: computed(() => {
                const views = new Map(this.ɵtileViews().map((view) => [view.tile().key, view]));
                return this.layout().flatMap(({ tile }) => views.get(tile.key) ?? []);
              }),
              paused: computed(() => this.mode() === 'edit'),
              presenting: this.presenting,
            }),
          ),
        );
      }
    });
  }

  /** Asks every tile's body to read again, each clearing what it shows first. */
  refreshAll(): void {
    this.tick.update((tick) => ({ generation: tick.generation + 1, clear: true, background: false }));
  }

  /**
   * What a report widget shows, resolved against the dashboard's `view`
   * for a stored report, or the app's coded reports for a coded one.
   *
   * @param widget - The report widget.
   * @returns The report, or `null` for one no one knows; the permission it lacks; and its title.
   */
  #report(widget: TmDashboardWidgetModel): { readonly report: TmTileReport | null; readonly denied: TmSecurableRef | null; readonly title: string | null } {
    const ref = widget.report;
    if (ref !== undefined && 'id' in ref) {
      // --- A stored report: its summary and missing access from the view, matched by the widget's row ---
      const entry = this.view()?.widgets.find((candidate) => `w${candidate.widgetId}` === widget.key);
      const summary = entry?.report ?? undefined;
      const missing = entry?.missingAccess;
      return {
        report: { ref, parameters: summary?.parameters, openable: summary?.readable === true },
        // The server decides a stored report's access (spec 0035 §6.2).
        denied: missing ? [missing.resource, missing.action] : null,
        title: summary ? this.#text([summary.title, summary.title2 ?? null, summary.title3 ?? null], undefined) : null,
      };
    }
    // --- A coded report: its metadata entry, whose securable the user must hold ---
    const coded = ref !== undefined && 'key' in ref ? this.#declarations.reports.find((entry) => entry.key === ref.key) : undefined;
    return coded === undefined
      ? { report: null, denied: null, title: null }
      : { report: { ref: { key: coded.key }, parameters: coded.parameters, openable: true }, denied: this.#lacks(coded.securable), title: this.#text(undefined, coded.titleKey) };
  }

  /**
   * The permission a tile requires, when the user lacks it.
   *
   * @param requires - The permission; absent when the tile requires none.
   * @returns The permission the user lacks; `null` when the user holds it, or none is required.
   */
  #lacks(requires: TmSecurableRef | undefined): TmSecurableRef | null {
    return requires !== undefined && !this.#permissions.can(requires[0], requires[1])() ? requires : null;
  }

  /**
   * A text a widget carries: its own content slots, the active slot else
   * slot 1, else its string key's text.
   *
   * @param slots - The widget's own text, if any.
   * @param key - The string key to fall back on, if any.
   * @returns The text, or `null` when neither gives one.
   */
  #text(slots: TmTextSlots | undefined, key: string | undefined): string | null {
    const own = slots && ((slots[this.#l10n.contentSlot() - 1] ?? '').trim() || (slots[0] ?? '').trim());
    if (own) {
      return own;
    }
    return key === undefined ? null : this.#l10n.ɵtext(key)();
  }
}
