// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LocationStrategy, NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  InjectionToken,
  Injector,
  input,
  linkedSignal,
  signal,
  untracked,
  ViewEncapsulation,
  type Signal,
  type Type,
} from '@angular/core';
import { Router } from '@angular/router';
import {
  TM_NOW,
  TmLocalization,
  TmPermissions,
  TmTelemetry,
  type TmJson,
  type TmLazyComponent,
  type TmReportArgs,
  type TmReportResult,
  type TmSecurableRef,
  type TmWidgetSize,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmRouteError,
} from '@tellma/core';
import { TmL10n } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import { TmCard } from '@tellma/core-ui/card';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmMenu, TmMenuTrigger, type TmMenuEntry } from '@tellma/core-ui/menu';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmTooltip } from '@tellma/core-ui/tooltip';

import { ɵTmDashboardChunks, type ɵTmDashboardChunkFailure } from './tm-dashboard-chunks';
import { ɵTM_DASHBOARD, ɵTM_REPORT_TILE, type TmHeldTile, type TmTileReport, type ɵTmReportTile, type ɵTmReportTileCommands } from './tm-dashboard-context';
import type { TmTileList } from './tm-list-tiles';
import type { TmPlacement } from './tm-pack-dashboard';
import { TM_WIDGET_CONTEXT, type TmWidgetContext, type TmWidgetRun, type TmWidgetTick } from './tm-widget-context';

// One tile of the grid (spec 0035 §8.4–§8.6): a labelled section on a card
// whose flush body fills the tile and scrolls inside it, so a tile's height
// never depends on its data. The header never changes with state: its title,
// a list type's count and "View all", or the options menu, and the status
// line's reserved row for a type that shows one. The tile's own states are
// its body's absence: a type no declaration knows is not available, and a
// type whose permission the user lacks is denied and never loads its body.
// Otherwise the body loads from its type's declaration, behind five
// skeleton rows (a chunk that did not load says so in its place, with the
// way back), reads its context through injectTmWidget(), and reports
// its runs back, which the status line shows. The tile keeps when its
// body's last run ended and whether one is under way, which the scheduler
// times its next refresh by (spec 0035 §11.1), and its menu offers what a
// report tile's body offers: Open report and Export to Excel (§8.4).

/** What a tile shows in its body. */
export type TmTileView = 'loading' | 'ready' | 'error' | 'denied' | 'unavailable';

/** What a tile's grid resolved for it. */
export interface TmTileModel {
  /** The tile's key. */
  readonly key: string;
  /** The widget type's key. */
  readonly type: string;
  /** The tile's title, already resolved. */
  readonly title: string;
  /** The tile's description, already resolved; `null` when it has none. */
  readonly description: string | null;
  /** The body's loader; `undefined` when no declaration knows the type. */
  readonly component: TmLazyComponent | undefined;
  /** The permission the type requires, when the user lacks it; the tile is denied. */
  readonly denied: TmSecurableRef | null;
  /** Whether the tile shows the status line. */
  readonly status: boolean;
  /** A built-in list type's count and "View all"; `null` for any other type, which shows the options menu. */
  readonly list: TmTileList | null;
  /** The tile's size, in cells. */
  readonly size: TmWidgetSize;
  /** The type's settings, parsed; `null` when the widget has none. */
  readonly settings: TmJson | null;
  /** The report a `core.report` tile shows; `null` for any other type. */
  readonly report: TmTileReport | null;
  /** How often the tile refreshes on its own, in minutes: its own interval, else its dashboard's; `null` for never. */
  readonly refreshMinutes: number | null;
}

/** Whether a tile's grid is the home page's, whose lists report the home's telemetry. Internal. */
export const TM_HOME_SURFACE = new InjectionToken<boolean>('TM_HOME_SURFACE', { factory: () => false });

/** The tick a tile starts with: no refresh asked for yet. */
const FIRST_TICK: TmWidgetTick = { generation: 0, clear: false, background: false };

/** The bodies already loaded, by loader, so a later tile of a type renders its body in its first frame. */
const loaded = new WeakMap<TmLazyComponent, Type<unknown>>();

/**
 * The loads under way, by loader, each settling with why it failed, or
 * `null` once the body is loaded, with the tiles that wait for it. The
 * tiles of one type that load together share one load, so a chunk they lose
 * asks for one recovery, and for none once they are all gone.
 */
const loading = new Map<TmLazyComponent, { readonly load: Promise<ɵTmDashboardChunkFailure | null>; readonly tiles: Set<TmDashboardTile> }>();

/** The tiles created so far, which number the ids of their descriptions. */
let tiles = 0;

/**
 * One dashboard tile: its card, its header, and its body or its state. A
 * grid creates its tiles; a page that lays out its own tiles may too.
 *
 * @example
 * ```html
 * <tm-dashboard-tile [tile]="model" [placement]="placement" [parameters]="args" />
 * ```
 */
@Component({
  selector: 'tm-dashboard-tile',
  imports: [NgComponentOutlet, TmButton, TmCard, TmEmptyState, TmIcon, TmMenu, TmMenuTrigger, ɵTmRouteError, TmSkeleton, TmTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The card's own elements are filled to the tile's height, so the rules
  // reach into its markup, each one through child combinators so a card
  // nested in a body keeps its own layout.
  encapsulation: ViewEncapsulation.None,
  template: `
    <!-- The tile's section, named by its title and described by its description, busy while its body loads. -->
    <section
      class="tm-dashboard-tile__section"
      [attr.aria-label]="tile().title"
      [attr.aria-describedby]="tile().description === null ? null : descriptionId"
      [attr.aria-busy]="busy() ? 'true' : null"
    >
      <tm-card [heading]="tile().title" [count]="tile().list?.count() ?? null" flush>
        <!-- The header's end: a list's "View all", or the options menu; neither on a denied tile, nor in present mode.
             Each branch has one root, which the card projects into its actions. -->
        @if (viewAllUrl(); as url) {
          <a tmCardActions class="tm-dashboard-tile__view-all" [href]="href(url)" [attr.aria-label]="viewAllLabel()" (click)="viewAll($event, url)">{{ viewAllText() }}</a>
        } @else if (menuShown()) {
          <ng-container ngProjectAs="[tmCardActions]">
            <button
              tmCardActions
              tmButton
              class="tm-dashboard-tile__options"
              variant="ghost"
              size="sm"
              type="button"
              [tmMenuTriggerFor]="options"
              [attr.aria-label]="optionsLabel()"
            >
              <tm-icon name="ellipsis" />
            </button>
            <tm-menu #options [items]="menu()" [aria-label]="optionsLabel()" />
          </ng-container>
        }
        @if (tile().status) {
          <!-- The status line: the description, then when the numbers were computed; its row is reserved before the first result. -->
          <span tmCardSubtitle class="tm-dashboard-tile__status" [tmTooltip]="statusTooltip()">
            @if (tile().description; as description) {
              <span class="tm-dashboard-tile__description">{{ description }}</span>
            }
            @if (updated(); as updated) {
              <span class="tm-dashboard-tile__updated">
                <time [attr.datetime]="updated.at">{{ updated.text }}</time>
                @if (updated.stale) {
                  <tm-icon class="tm-dashboard-tile__stale" name="circle-alert" [label]="updated.staleLabel" />
                }
                @if (updated.totals) {
                  <span>{{ updated.totals }}</span>
                }
              </span>
            } @else if (statusPending()) {
              <tm-skeleton class="tm-dashboard-tile__status-bar" shape="line" width="7rem" />
            }
          </span>
        }
        @switch (view()) {
          @case ('ready') {
            <!-- The type's body, which reads the tile's context. -->
            <ng-container *ngComponentOutlet="body(); injector: bodyInjector" />
          }
          @case ('denied') {
            <!-- No access: the permission it needs, and no run. -->
            <tm-empty-state size="panel" icon="lock" [heading]="forbiddenTitle()">{{ forbiddenMessage() }}</tm-empty-state>
          }
          @case ('unavailable') {
            <!-- A type no declaration knows. -->
            <tm-empty-state size="panel" icon="puzzle" [heading]="unavailable()" />
          }
          @case ('error') {
            <!-- The body's chunk did not load: client-outdated with Reload, or offline with Try again. -->
            <tm-route-error [view]="errorViews[failed()!.kind]" (retry)="retry()" />
          }
          @default {
            <!-- The body's chunk is loading: five list rows, as the home skeleton draws. -->
            <tm-skeleton class="tm-dashboard-frame__rows" shape="line" [lines]="5" />
          }
        }
      </tm-card>
      @if (tile().description; as description) {
        <!-- The full description, which describes the section. -->
        <span class="tm-dashboard-tile__described" [id]="descriptionId">{{ description }}</span>
      }
    </section>
  `,
  styles: `
    .tm-dashboard-tile {
      display: block;
    }
    .tm-dashboard-tile > .tm-dashboard-tile__section {
      block-size: 100%;
    }
    .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card {
      display: flex;
      flex-direction: column;
      block-size: 100%;
    }
    .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card > .tm-card__region {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }
    .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card > .tm-card__region > .tm-card__body {
      flex: 1 1 auto;
      min-block-size: 0;
      overflow: auto;
    }

    /* The header's end keeps the heading row's height: the link is one text line, and the
       options button overhangs the row's line box rather than grow it. */
    .tm-dashboard-tile__view-all {
      color: var(--text-link);
      font-size: var(--text-xs);
      font-weight: var(--weight-medium);
      line-height: var(--card-line-height);
      text-decoration: none;
      white-space: nowrap;
    }
    .tm-dashboard-tile__view-all:hover {
      text-decoration: underline;
    }
    /* The token ring, with a transparent real outline beneath it that forced colors repaint. */
    .tm-dashboard-tile__view-all:focus-visible {
      border-radius: var(--radius-xs);
      outline: var(--focus-ring-width) solid transparent;
      outline-offset: var(--focus-ring-offset);
      box-shadow: var(--focus-ring);
    }
    .tm-dashboard-tile > .tm-dashboard-tile__section > .tm-card > .tm-card__header > .tm-card__heading-row > .tm-card__actions {
      block-size: var(--card-line-height);
    }

    /* The status line: one line, the description ellipsized first, then the time. It is one
       text line tall whatever it holds, so the skeleton bar before the first result, the text
       after it and the empty line after a failed first run all keep the header's height. */
    .tm-dashboard-tile__status {
      display: flex;
      align-items: center;
      block-size: var(--card-subtitle-line-height);
      gap: var(--space-1);
      min-inline-size: 0;
      overflow: hidden;
      white-space: nowrap;
    }
    .tm-dashboard-tile__description {
      flex: 0 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tm-dashboard-tile__description + .tm-dashboard-tile__updated::before {
      content: '·';
      margin-inline-end: var(--space-1);
    }
    /* The time, the stale marker and the totals note are items of the line itself, so the marker
       comes and goes after the time without resizing a box around it: in a right-to-left line a
       growing wrapper would move the time inside it, which the browser records as a shift. None
       of them shrinks; the description gives way first. */
    .tm-dashboard-tile__updated {
      display: contents;
    }
    .tm-dashboard-tile__updated > *,
    .tm-dashboard-tile__updated::before {
      flex: none;
    }
    .tm-dashboard-tile__updated > span::before {
      content: '·';
      margin-inline-end: var(--space-1);
    }
    .tm-dashboard-tile__stale {
      --icon-size: 16px;

      color: var(--warning);
    }
    .tm-dashboard-tile__status-bar {
      flex: none;
    }

    /* The description that names the section to assistive technology alone. */
    .tm-dashboard-tile__described {
      position: absolute;
      inline-size: 1px;
      block-size: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  `,
  host: {
    class: 'tm-dashboard-tile tm-dashboard-grid__cell',
    '[attr.data-tile]': 'tile().key',
    '[style.--tm-col]': 'placement().col',
    '[style.--tm-span]': 'placement().span',
    '[style.--tm-row]': 'placement().row',
    '[style.--tm-rows]': 'placement().rows',
    '[style.--tm-row-narrow]': 'placement().rowNarrow',
  },
})
export class TmDashboardTile {
  readonly #l10n = inject(TmLocalization);
  readonly #formats = inject(TmL10n);
  readonly #permissions = inject(TmPermissions);
  readonly #router = inject(Router);
  readonly #location = inject(LocationStrategy);
  readonly #telemetry = inject(TmTelemetry);
  readonly #chunks = inject(ɵTmDashboardChunks);
  readonly #home = inject(TM_HOME_SURFACE);
  readonly #now = inject(TM_NOW);

  /** What the grid resolved for the tile. */
  readonly tile = input.required<TmTileModel>();

  /** The tile's place on the grid. */
  readonly placement = input.required<TmPlacement>();

  /** The dashboard's supplied arguments, which the body reads; default none. */
  readonly parameters = input<TmReportArgs>({});

  /** Whether the dashboard is presented, which shows no menu; default `false`. */
  readonly presenting = input(false);

  /** Whether the dashboard is viewed or edited, which the body reads; default `'view'`. */
  readonly mode = input<'view' | 'edit'>('view');

  /** The grid's refresh requests; each new value ticks the body. */
  readonly tick = input<TmWidgetTick>(FIRST_TICK);

  /** The body's tick: the grid's requests, and the tile's own Refresh, each a new generation. */
  readonly #tick = linkedSignal<TmWidgetTick, TmWidgetTick>({
    source: this.tick,
    computation: (grid, previous) => (previous === undefined ? grid : { ...grid, generation: previous.value.generation + 1 }),
  });

  /** The body's last reported run; `null` before it reports one. */
  readonly #run = signal<TmWidgetRun | null>(null);

  /** When the shown numbers were computed, kept across a failed run over them. */
  readonly #executedAt = signal<string | null>(null);

  /** Whether the held numbers are stale: a run failed over them, and none has succeeded since. */
  readonly #stale = signal(false);

  /**
   * When the stale numbers a return or a swap of mode handed the tile were
   * computed: the body shows them again with that time, which keeps the
   * marker; `null` once another result or a clearing refresh replaces them.
   */
  #staleAt: string | null = null;

  /** Whether a tick asked for a run the body has not reported yet. */
  readonly #pending = signal(false);

  /** When the body's last run ended, in epoch milliseconds: a return's held tile's; `null` before one, and while it waits. */
  readonly #endedAt = signal<number | null>(null);

  /** What the body offers the menu: a report tile's Open report and Export to Excel. */
  readonly #commands = signal<ɵTmReportTileCommands | null>(null);

  /** The generation whose clear has dropped the held numbers, so a later run in it keeps the next ones. */
  #cleared = -1;

  /** How the tile's last load ended: its loader, and why it failed, or `null` when it loaded; `null` before one ends, and once tried again. */
  readonly #ended = signal<{ readonly load: TmLazyComponent; readonly failure: ɵTmDashboardChunkFailure | null } | null>(null);

  /** Why the body's chunk did not load; `null` while it loads or has loaded. */
  protected readonly failed = computed(() => {
    const ended = this.#ended();
    return ended !== null && ended.load === this.tile().component ? ended.failure : null;
  });

  /** The inline views of a chunk that did not load. */
  protected readonly errorViews = ɵTM_ROUTE_ERROR_VIEWS;

  /** Whether the tile has been destroyed, so a late load renders nothing. */
  #destroyed = false;

  /** The id of the element that holds the description. */
  protected readonly descriptionId = `tm-dashboard-tile-${++tiles}-description`;

  /** The context the body reads. */
  readonly #context: TmWidgetContext = {
    key: '',
    type: '',
    settings: computed(() => this.tile().settings),
    parameters: this.parameters,
    mode: this.mode,
    size: computed(() => this.tile().size, { equal: (a, b) => a.w === b.w && a.h === b.h }),
    tick: this.#tick.asReadonly(),
    report: (state) => this.#report(state),
  };

  /** The injector the body is created in, which provides its context, and a report tile's resolution and menu seam. */
  protected readonly bodyInjector = Injector.create({
    providers: [
      { provide: TM_WIDGET_CONTEXT, useFactory: () => ({ ...this.#context, key: this.tile().key, type: this.tile().type }) },
      { provide: ɵTM_REPORT_TILE, useValue: { report: computed(() => this.tile().report), commands: this.#commands } satisfies ɵTmReportTile },
    ],
    parent: inject(Injector),
  });

  /** What the tile shows. */
  readonly view: Signal<TmTileView> = computed(() => {
    const tile = this.tile();
    if (tile.component === undefined) {
      return 'unavailable';
    }
    if (tile.denied !== null) {
      return 'denied';
    }
    if (this.failed() !== null) {
      return 'error';
    }
    return this.body() === null ? 'loading' : 'ready';
  });

  /** The body's run, as it last reported it; `null` before it reports one. */
  readonly run: Signal<TmWidgetRun | null> = computed(() => (this.view() === 'ready' ? this.#run() : null));

  /** When the numbers the tile shows were computed; `null` before the first result. */
  readonly executedAt: Signal<string | null> = this.#executedAt.asReadonly();

  /** Whether a run failed over the numbers shown. Internal: the grid's tile states read it. */
  readonly ɵstale: Signal<boolean> = this.#stale.asReadonly();

  /** When the body's last run ended, in epoch milliseconds; `null` before one and while it waits. Internal: the scheduler reads it. */
  readonly ɵendedAt: Signal<number | null> = this.#endedAt.asReadonly();

  /** A report tile's shown result; `undefined` for any other tile, and before a result. Internal: the dashboard page reads its defaults. */
  readonly ɵresult: Signal<TmReportResult | undefined> = computed(() => this.#commands()?.held()?.result);

  /** Whether a run is asked for or under way. Internal: the scheduler never ticks a running tile. */
  readonly ɵrunning: Signal<boolean> = computed(() => this.#pending() || this.run()?.status === 'loading');

  /** Whether the tile is busy: its body's chunk, or its body's first run, is loading. */
  protected readonly busy = computed(() => this.view() === 'loading' || (this.run()?.status === 'loading' && this.#executedAt() === null));

  /** The body to render: the one loaded for this tile's type, by any tile. */
  protected readonly body: Signal<Type<unknown> | null> = computed(() => {
    const component = this.tile().component;
    if (component === undefined) {
      return null;
    }
    // Read again once this tile's load ends.
    this.#ended();
    return loaded.get(component) ?? null;
  });

  /** Whether the options menu shows: a type that is not a list, in view mode, not denied, not presented. */
  protected readonly menuShown = computed(() => this.tile().list === null && this.tile().denied === null && !this.presenting());

  /** A list's "View all" page, when it shows: in view mode, not denied, not presented; else `null`. */
  protected readonly viewAllUrl = computed(() => (this.tile().denied === null && !this.presenting() ? (this.tile().list?.viewAll ?? null) : null));

  /** The options menu's accessible name: "Widget options for {title}". */
  protected readonly optionsLabel: Signal<string> = computed(() => this.#l10n.ɵtext('tm.dashboard.options', { title: this.tile().title })());

  /** The options menu's commands in view mode: Refresh, then what a report tile's body adds (Open report, Export to Excel). */
  protected readonly menu: Signal<readonly TmMenuEntry[]> = computed(() => [
    { id: 'refresh', label: this.#l10n.ɵtext('tm.dashboard.refresh')(), icon: 'refresh-cw', action: () => this.refresh() },
    ...(this.#commands()?.menu() ?? []),
  ]);

  /** "View all". */
  protected readonly viewAllText = this.#l10n.ɵtext('tm.dashboard.viewAll');

  /** "View all"'s accessible name, which names its list. */
  protected readonly viewAllLabel: Signal<string> = computed(() => this.#l10n.ɵtext('tm.dashboard.viewAllOf', { title: this.tile().title })());

  /** Whether the status line still waits for the body's first result: a failed first run, or a wait for a value, leaves it empty. */
  protected readonly statusPending = computed(() => this.run()?.status !== 'error' && this.run()?.status !== 'waiting');

  /** The status line's time, its stale marker and its omitted-totals note, once a result exists. */
  protected readonly updated: Signal<{
    readonly at: string;
    readonly text: string;
    readonly stale: boolean;
    readonly staleLabel: string;
    readonly totals: string | null;
  } | null> = computed(() => {
    const at = this.#executedAt();
    if (at === null || this.view() !== 'ready') {
      return null;
    }
    const time = this.#time(at);
    const run = this.#run();
    return {
      at,
      text: this.#l10n.ɵtext('tm.dashboard.updated', { time })(),
      stale: this.#stale(),
      staleLabel: this.#l10n.ɵtext('tm.dashboard.stale', { time })(),
      totals: run?.totalsOmitted ? this.#l10n.ɵtext('tm.dashboard.totalsOmitted')() : null,
    };
  });

  /** The status line's tooltip: the full description, then the omitted-totals sentence. */
  protected readonly statusTooltip: Signal<string> = computed(() =>
    [this.tile().description, this.updated()?.totals && this.#l10n.ɵtext('tm.dashboard.totalsOmittedHint')()]
      .filter(Boolean)
      .join(' '),
  );

  /** The no-access state's heading. */
  protected readonly forbiddenTitle = this.#l10n.ɵtext('tm.errors.forbidden.title');

  /** The no-access state's message, naming the permission the type needs; only a denied tile reads it. */
  protected readonly forbiddenMessage: Signal<string> = computed(() =>
    this.#l10n.ɵtext('tm.errors.forbidden.message', { permission: this.#permissions.label(...this.tile().denied!)() })(),
  );

  /** The not-available state's heading. */
  protected readonly unavailable = this.#l10n.ɵtext('tm.dashboard.unavailable');

  /** Loads the body whenever the tile shows one that has not loaded, and takes a return's held run end. */
  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.#destroyed = true;
      loading.forEach(({ tiles }) => tiles.delete(this));
    });
    // A return's held tile shows at once; its due time counts from its held run's end (spec 0035 §11.4),
    // and numbers a run failed over stay marked stale when the body shows them again (§8.5).
    const dashboard = inject(ɵTM_DASHBOARD, { optional: true });
    effect(() => {
      const held = dashboard?.held()[this.tile().key];
      untracked(() => {
        if (this.#endedAt() === null && held !== undefined) {
          this.#endedAt.set(held.endedAt);
          this.#staleAt = held.stale === true ? held.result.executedAt : null;
        }
      });
    });
    effect(() => {
      const component = this.tile().component;
      if (component !== undefined && this.view() === 'loading') {
        untracked(() => void this.#load(component));
      }
    });
  }

  /** Refreshes the body, clearing what it shows first: a user's refresh always clears. */
  refresh(): void {
    this.ɵtick(true, false);
    if (!this.#home) {
      this.#telemetry.event('tm.dashboard.refreshed', { trigger: 'tile', tiles: '1' });
    }
  }

  /**
   * Asks the body to read again. Internal: the scheduler ticks a due tile.
   *
   * @param clear - Whether the body drops what it shows first.
   * @param background - Whether the read is a background one, which renews no session.
   */
  ɵtick(clear: boolean, background: boolean): void {
    this.#pending.set(true);
    this.#tick.update((tick) => ({ generation: tick.generation + 1, clear, background }));
  }

  /**
   * What a report tile shows, to remember for a return: its result and view,
   * its last run's end, and whether a run failed over the result. Internal:
   * the grid collects it.
   *
   * @returns The held tile; `undefined` for any other tile, and before a result.
   */
  ɵheld(): TmHeldTile | undefined {
    const held = untracked(this.#commands)?.held();
    const endedAt = untracked(this.#endedAt);
    return held === undefined || endedAt === null ? undefined : { ...held, endedAt, ...(untracked(this.#stale) && { stale: true }) };
  }

  /** Offline's Try again: loads the body again, or the document after a module that failed. */
  protected retry(): void {
    this.#chunks.retry(this.failed()!, () => this.#ended.set(null));
  }

  /**
   * A link's `href`, under the app's base.
   *
   * @param url - The app URL.
   * @returns The `href`.
   */
  protected href(url: string): string {
    return this.#location.prepareExternalUrl(url);
  }

  /**
   * Follows "View all" in the app, and reports it on the home page; a click
   * that opens a new tab or window stays the browser's.
   *
   * @param event - The click.
   * @param url - The list's page.
   */
  protected viewAll(event: MouseEvent, url: string): void {
    const list = this.tile().list?.list;
    if (this.#home && (list === 'to-me' || list === 'by-me')) {
      this.#telemetry.event('tm.home.view-all', { list });
    }
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    void this.#router.navigateByUrl(url);
  }

  /**
   * Records a run the body reported: a result's time is kept until the next
   * result, so a failure over held numbers marks them stale until a run
   * succeeds.
   *
   * @param state - The run.
   */
  #report(state: TmWidgetRun): void {
    if (this.#destroyed) {
      return;
    }
    // --- The run's end, which times the next refresh: a run that ended, or a first result shown with no held end ---
    const previous = untracked(this.#run);
    if (state.status === 'waiting') {
      this.#endedAt.set(null);
    } else if (state.status !== 'loading' && (previous?.status === 'loading' || untracked(this.#endedAt) === null)) {
      this.#endedAt.set(this.#now());
    }
    // A tick's run has begun or ended once the body reports anything but the result it already showed.
    if (state.status !== 'ready' || state.executedAt !== previous?.executedAt) {
      this.#pending.set(false);
    }
    this.#run.set(state);
    const tick = untracked(this.#tick);
    if (state.executedAt) {
      // A result replaces the held numbers, and clears the stale marker; the
      // stale numbers a return or a swap of mode handed over, shown again
      // (and while a run over them loads), keep it.
      const handedStale = state.executedAt === this.#staleAt;
      this.#executedAt.set(state.executedAt);
      this.#stale.set(handedStale);
      if (!handedStale) {
        this.#staleAt = null;
      }
    } else if (state.status === 'loading' && tick.clear && tick.generation !== this.#cleared) {
      // A cleared refresh drops the held numbers once, and the line waits
      // again; a later run in the same generation (a parameter change, say)
      // keeps whatever the refresh brought back.
      this.#cleared = tick.generation;
      this.#executedAt.set(null);
      this.#stale.set(false);
      this.#staleAt = null;
    } else if (state.status === 'error' && untracked(this.#executedAt) !== null) {
      // A failure over held numbers marks them stale until a run succeeds;
      // a run that starts meanwhile keeps the marker (0035 §8.5).
      this.#stale.set(true);
    }
  }

  /**
   * A run's time as the status line writes it: the time alone for a run
   * today in the display zone, else the date and the time.
   *
   * @param at - The instant, as ISO 8601.
   * @returns The text.
   */
  #time(at: string): string {
    const today = (instant: string): string => this.#formats.formatDateTime(instant, { timeStyle: 'none', zoneLabel: 'none' });
    return today(at) === today(new Date(this.#now()).toISOString())
      ? this.#formats.formatTime(at)
      : this.#formats.formatDateTime(at, { dateStyle: 'medium' });
  }

  /**
   * Loads a type's body, with every other tile that is loading it.
   *
   * @param component - The type's loader.
   * @returns A promise that settles once the body or the failure shows.
   */
  async #load(component: TmLazyComponent): Promise<void> {
    let shared = loading.get(component);
    if (shared === undefined) {
      const tiles = new Set<TmDashboardTile>();
      shared = { load: this.#fetch(component, tiles), tiles };
      loading.set(component, shared);
    }
    shared.tiles.add(this);
    const failure = await shared.load;
    if (!this.#destroyed) {
      this.#ended.set({ load: component, failure });
    }
  }

  /**
   * Loads a type's body for every tile. A failure is reported, and follows
   * the platform's rule for a lost chunk: when the document reloads for it,
   * the promise never settles.
   *
   * @param component - The type's loader.
   * @param tiles - The tiles that wait for it.
   * @returns Why the load failed; `null` once the body is loaded.
   */
  async #fetch(component: TmLazyComponent, tiles: ReadonlySet<TmDashboardTile>): Promise<ɵTmDashboardChunkFailure | null> {
    try {
      const module = await component();
      loaded.set(component, typeof module === 'function' ? module : module.default);
      return null;
    } catch (error) {
      return await this.#chunks.failure(error, 'tm-dashboard-tile', tiles.size > 0);
    } finally {
      loading.delete(component);
    }
  }
}
