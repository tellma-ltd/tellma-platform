// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  createEnvironmentInjector,
  DestroyRef,
  effect,
  ElementRef,
  EnvironmentInjector,
  forwardRef,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
  type Signal,
  type Type,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import {
  provideTmPageScope,
  TM_NOW,
  tmPreferenceKey,
  TmPageActions,
  TmPageContexts,
  TmPreferences,
  TmShell,
  TmTelemetry,
  TmTitleStrategy,
  TmUrls,
  ɵTM_ROUTE_ERROR_VIEWS,
  ɵTmLaunchTimer,
  ɵTmRouteError,
  type TmDashboardView,
  type TmJson,
  type TmJsonObject,
  type TmPageActionInput,
  type TmPageContext,
  type TmPreferenceKey,
  type TmReportArgs,
  type TmReportParameter,
  ɵtmWithStrings,
} from '@tellma/core';
import { injectTmDetails, TmDetailsHeaderBand, ɵTM_PAGE_ACTION_BAR_HOST } from '@tellma/core/details';
import { TmEntityActions } from '@tellma/core/entity';
import { TmPageState, tmPageStateKey, type TmPageStateKey } from '@tellma/core/memory';
import type { ɵTmReportBarSource, TmReportHostMode } from '@tellma/core/reports';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIconRegistry, type TmIconSource } from '@tellma/core-ui/icon';
import type { TmMenuGroup } from '@tellma/core-ui/menu';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import Maximize from 'lucide/dist/esm/icons/maximize.mjs';
import Presentation from 'lucide/dist/esm/icons/presentation.mjs';
import Share2 from 'lucide/dist/esm/icons/share-2.mjs';
import X from 'lucide/dist/esm/icons/x.mjs';

import { ɵtmWidgetSources } from './tm-bind-widget-arguments';
import { ɵTmDashboardChunks, type ɵTmDashboardChunkFailure } from './tm-dashboard-chunks';
import { ɵTM_DASHBOARD_BAR, ɵtmTileBucket, type TmHeldTile } from './tm-dashboard-context';
import { TmDashboardGrid, type TmTileState } from './tm-dashboard-grid';
import type { TmDashboardTile } from './tm-dashboard-tile';
import { tmDashboardModel, type TmDashboardModel } from './tm-dashboard-model';
import { ɵtmDashboardPageStrings } from './tm-dashboard-page-strings';
import { tmPrepareDashboards } from './tm-dashboard-setup';

// The stored dashboard's page (spec 0035 §12), the `core.Dashboard` details
// host's `page` hatch and a chunk of its own. The host draws the compact
// header, its modes and its record actions. The page adds the body's
// skeleton while the record loads (§12.3), drawn in the frame that draws the
// header's title row, and then the parameter bar in the header's band
// (§10.3), the grid, its own actions (§12.2), present mode (§12.4), the page
// state a return restores (§11.4), the `dashboard` page context and the
// dashboard's telemetry (§16). The supplied arguments
// come from the URL, where any `p.*` key defines every parameter, else from
// the page state, else from the remembered values, else none. A return shows
// a tile's held result only when the tile sends the arguments it ran with.
// Present mode publishes the page context again in a
// page scope of its own, which holds its two actions alone. The report
// codec and the parameter bar load from /reports on demand; a load that
// fails shows client-outdated or offline in the body's place, with Reload or
// Try again. The tiles entry the page remembers names the reports and the
// entities its results show, so a write to either makes a return run the
// tiles again; a stale mark lasts one return.

/** What the page remembers for a return within the app. */
interface TmDashboardPageMemory {
  /** The supplied arguments. */
  readonly args: TmReportArgs;
  /** What each report tile showed, by key. */
  readonly held: Readonly<Record<string, TmHeldTile>>;
  /** The body's scroll offset, in pixels. */
  readonly scroll: number;
}

/** The remembered values, as a dashboard's preference stores them. */
interface TmDashboardValues {
  /** The shape's version. */
  readonly v: 1;
  /** The supplied arguments. */
  readonly args: TmReportArgs;
}

/** The report entry point's URL codec, once loaded. */
interface TmCodec {
  /** Reads a URL's `p.*` arguments; `null` when it has none. */
  readonly from: (params: URLSearchParams, parameters: readonly TmReportParameter[]) => TmReportArgs | null;
  /** Writes arguments as `p.*` query parameters. */
  readonly to: (args: TmReportArgs, parameters: readonly TmReportParameter[]) => readonly (readonly [string, string])[];
  /** Loads the parameter bar. */
  readonly bar: () => Promise<Type<unknown>>;
}

/** The remembered values while none are stored. */
const NO_VALUES: TmDashboardValues = { v: 1, args: {} };

/** How old a held result may be, in milliseconds, before a return runs a tile that never refreshes on its own. */
const HELD_FRESH_MS = 5 * 60_000;

/** How long the pointer stays shown without moving in present mode, in milliseconds. */
const POINTER_MS = 3_000;

/** The glyphs the page draws that the app may not have registered. */
const ICONS: Readonly<Record<string, TmIconSource>> = { maximize: Maximize, presentation: Presentation, 'share-2': Share2, x: X };

/** The remembered values' keys, one per dashboard. */
const valueKeys = new Map<number, TmPreferenceKey<TmDashboardValues>>();

/** The More actions menu in present mode, which holds nothing. */
const NO_MENU: Signal<readonly TmMenuGroup[]> = signal<readonly TmMenuGroup[]>([]).asReadonly();

/**
 * Whether stored values have the remembered values' shape.
 *
 * @param value - The stored value.
 * @returns Whether they do.
 */
function dashboardValues(value: unknown): value is TmDashboardValues {
  const args = (value as { readonly args?: unknown } | null)?.['args'];
  return (value as { readonly v?: unknown } | null)?.['v'] === 1 && typeof args === 'object' && args !== null && !Array.isArray(args);
}

/**
 * Supplied arguments without the unset ones: a `null` or empty value unsets its parameter.
 *
 * @param args - The arguments.
 * @returns The supplied ones.
 */
function supplied(args: TmReportArgs): TmReportArgs {
  return Object.fromEntries(Object.entries(args).filter(([, value]) => value !== null && value !== ''));
}

/**
 * Whether two sets of arguments hold the same values, in any order.
 *
 * @param a - One set.
 * @param b - The other.
 * @returns Whether every key holds the same JSON in both.
 */
function sameArgs(a: TmReportArgs, b: TmReportArgs): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && JSON.stringify(a[key]) === JSON.stringify(b[key]));
}

// Spec 0035 §11.4: a write to a report or to the rows a tile shows marks the remembered tiles stale.

/**
 * The entities whose writes make the remembered tiles stale: the reports,
 * whose definitions the tiles ran, and the root of each held result, whose
 * rows it shows.
 *
 * @param held - The held tiles, by key.
 * @returns The entities' names, each once.
 */
function shownBy(held: Readonly<Record<string, TmHeldTile>>): readonly string[] {
  const roots = Object.values(held).flatMap((tile) => (tile.result.root === undefined ? [] : [tile.result.root]));
  return [...new Set(['core.Report', ...roots])];
}

/** What shows a dashboard's tiles, the grid or the editor, as the page reads it. */
interface TmTileSurface {
  /** Each tile's state, in reading order. */
  readonly tiles: Signal<readonly TmTileState[]>;
  /** The tiles' components, in reading order. */
  readonly ɵtileViews: Signal<readonly TmDashboardTile[]>;
}

/**
 * The stored dashboard's page: the parameter bar in the header's band, the
 * grid of its widgets, its actions and present mode. Internal:
 * `tmDashboardPage()` loads it as `core.Dashboard`'s details hatch.
 */
@Component({
  selector: 'tm-dashboard-page',
  imports: [NgComponentOutlet, TmButton, TmDashboardGrid, TmDetailsHeaderBand, TmEmptyState, TmSkeleton, ɵTmRouteError],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The pointer rule reaches the document's root, which present mode marks.
  encapsulation: ViewEncapsulation.None,
  providers: [{ provide: ɵTM_DASHBOARD_BAR, useExisting: forwardRef(() => TmDashboardPage) }],
  host: {
    class: 'tm-dashboard-page',
    '[class.tm-dashboard-page--presenting]': 'presenting()',
  },
  template: `
    <!-- The parameter bar in the header's band, when the dashboard declares parameters; compact while presenting -->
    <ng-template tmDetailsHeaderBand>
      @if (ready() && model().parameters.length > 0 && barComponent(); as bar) {
        <ng-container *ngComponentOutlet="bar; inputs: { host: source, compact: presenting() }" />
      }
    </ng-template>

    @if (failed(); as failure) {
      <!-- The report entry point or the bar did not load: client-outdated with Reload, or offline with Try again -->
      <div class="tm-dashboard-band">
        <tm-route-error class="tm-dashboard-column" [view]="errorViews[failure.kind]" (retry)="retry()" />
      </div>
    } @else if (!ready()) {
      <!-- Until the record and the arguments are read: the body's one block on the grid's band, in the centred
           column, holding no control, drawn with the header's title row so the body is never empty -->
      <div class="tm-dashboard-band">
        <div class="tm-dashboard-column tm-dashboard-page__skeleton">
          <tm-skeleton shape="block" height="24rem" />
        </div>
      </div>
    } @else if (details.mode() !== 'view') {
      <!-- Edit and create mode: the editor, a chunk of its own, in the grid's place -->
      @if (editor(); as component) {
        <ng-container #editorOutlet [ngComponentOutlet]="component" [ngComponentOutletInputs]="{ label: title(), parameters: args(), held: held() }" />
      }
    } @else {
      @if (model().widgets.length === 0) {
        <!-- No widgets: the empty state, which offers to add some to a user who may edit -->
        <tm-empty-state icon="layout-dashboard" [heading]="text('empty')">
          @if (details.can.edit()) {
            <button tmButton tmEmptyStateActions type="button" variant="primary" (pointerenter)="prefetch()" (focus)="prefetch()" (click)="details.edit()">
              {{ text('addWidgets') }}
            </button>
          }
        </tm-empty-state>
      } @else {
        <!-- The grid on its band, in the centred column; a denied tile shows its lock -->
        <div class="tm-dashboard-band">
          <tm-dashboard-grid
            #grid
            class="tm-dashboard-column"
            denied="show"
            [widgets]="model().widgets"
            [label]="title()"
            [parameters]="args()"
            [dashboardParameters]="model().parameters"
            [dashboardId]="id() ?? undefined"
            [refreshMinutes]="model().refreshMinutes"
            [view]="view()"
            [presenting]="presenting()"
            mode="view"
            [held]="held()"
          />
        </div>
      }
    }
  `,
  styles: `
    .tm-dashboard-page {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-block-size: 100%;
    }

    /* The body's block while the record loads, inset as the grid insets its tiles. */
    .tm-dashboard-page__skeleton {
      padding: var(--tm-dashboard-padding-block) var(--tm-dashboard-padding-inline);
    }

    /* Present mode lifts the column's cap. */
    .tm-dashboard-page--presenting {
      --tm-dashboard-max-inline: none;
    }

    /* Present mode hides a pointer that has not moved for a while, unanimated. */
    :root[data-tm-pointer-hidden],
    :root[data-tm-pointer-hidden] * {
      cursor: none !important;
    }
  `,
})
export class TmDashboardPage {
  readonly #injector = inject(Injector);
  readonly #destroyRef = inject(DestroyRef);
  readonly #document = inject(DOCUMENT);
  readonly #router = inject(Router);
  readonly #urls = inject(TmUrls);
  readonly #actions = inject(TmPageActions);
  readonly #preferences = inject(TmPreferences);
  readonly #pageState = inject(TmPageState);
  readonly #telemetry = inject(TmTelemetry);
  readonly #now = inject(TM_NOW);
  readonly #l10n = ɵtmDashboardPageStrings(this.#injector);
  readonly #element: HTMLElement = inject(ElementRef).nativeElement;

  /** The record's context, which the details host provides. */
  protected readonly details = injectTmDetails();

  /** The grid, once it renders. */
  private readonly grid = viewChild<TmDashboardGrid>('grid');

  /**
   * What shows the tiles: the grid in view mode, the editor in edit and
   * create mode. The page context, the parameter bar's agreed defaults, the
   * page state a return restores and the visit's telemetry read whichever shows.
   */
  readonly #surface: Signal<TmTileSurface | undefined> = computed(
    () => this.grid() ?? (this.editorOutlet()?.componentInstance as TmTileSurface | null | undefined) ?? undefined,
  );

  /** The dashboard's id; `null` while it has none. */
  protected readonly id: Signal<number | null> = computed(() => {
    const id = Number(this.details.id());
    return this.details.id() === null || Number.isNaN(id) ? null : id;
  });

  /** The dashboard as the grid lays it out: the record, or the working copy outside view mode. */
  protected readonly model: Signal<TmDashboardModel> = computed(() =>
    tmDashboardModel(((this.details.mode() === 'view' ? this.details.entity() : this.details.model()) ?? {}) as TmJsonObject),
  );

  /** The `view` extra, which resolves the stored reports' tiles. */
  protected readonly view: Signal<TmDashboardView | undefined> = computed(
    () => this.details.extras()['view'] as unknown as TmDashboardView | undefined,
  );

  /** The routed page's title: the dashboard's, which also names the grid. */
  protected readonly title: Signal<string> = inject(TmTitleStrategy).pageTitle;

  /** The report entry point's codec and bar loader, once loaded. */
  readonly #codec = signal<TmCodec | null>(null);

  /** The parameter bar's component, once its chunk loads. */
  protected readonly barComponent = signal<Type<unknown> | null>(null);

  /** The code the page loads beyond its own chunk. */
  readonly #chunks = inject(ɵTmDashboardChunks);

  /** Why the report entry point or the bar did not load; `null` while neither failed. */
  protected readonly failed = signal<ɵTmDashboardChunkFailure | null>(null);

  /** The inline views of a chunk that did not load. */
  protected readonly errorViews = ɵTM_ROUTE_ERROR_VIEWS;

  /** Counts the bar's loads asked for, so Try again asks again. */
  readonly #barAttempts = signal(0);

  /** The supplied arguments; `null` until the page has read them. */
  readonly #args = signal<TmReportArgs | null>(null);

  /** The supplied arguments. */
  protected readonly args: Signal<TmReportArgs> = computed(() => this.#args() ?? {});

  /** Whether the page shows its body: the record and the arguments are read. */
  protected readonly ready: Signal<boolean> = computed(() => this.#args() !== null);

  /** What each report tile shows at once: a return's, read as the page opens, then what the grid or the editor last showed as the other takes over. */
  protected readonly held = signal<Readonly<Record<string, TmHeldTile>>>({});

  /** The editor's component, once its chunk loads. */
  protected readonly editor = signal<Type<unknown> | null>(null);

  /** The editor's chunk, once asked for. */
  #editorChunk: Promise<Type<unknown>> | null = null;

  /** The editor, while it shows; the parameter bar's outlet is another. */
  private readonly editorOutlet = viewChild('editorOutlet', { read: NgComponentOutlet });

  /** The URL's query, kept current with each navigation. */
  readonly #query = signal(this.#queryOf(this.#router.url));

  /** The path the page opened at, which a later navigation's URL must keep for the page to follow its query; `null` until it opens. */
  #opened: string | null = null;

  /** Whether the page is in present mode: the URL holds `present`. */
  protected readonly presenting: Signal<boolean> = computed(() => this.#query().has('present'));

  /** Whether the document is full screen, as it changes. */
  readonly #fullscreen = signal(false);

  /** The screen wake lock held in present mode; `null` without one. */
  #wakeLock: WakeLockSentinel | null = null;

  /** Whether present mode was entered with full screen, which then ends it when full screen ends. */
  #enteredFullscreen = false;

  /** Whether present mode wants the wake lock: from Present's click until the mode ends. */
  #wantLock = false;

  /** Each report tile with its shown result, in reading order. */
  readonly #reports = computed(() =>
    (this.#surface()?.ɵtileViews() ?? []).flatMap((view) => (view.tile().report === null ? [] : [{ tile: view.tile(), result: view.ɵresult() }])),
  );

  /** The values each unset dashboard parameter takes on every tile it feeds, when they all agree. */
  readonly #effective: Signal<Readonly<Record<string, TmJson>>> = computed(() => {
    // The dashboard parameter's key, and the agreed value as JSON text; `null` where tiles disagree or none echoes a default.
    const echoes = new Map<string, string | null>();
    for (const { tile, result } of this.#reports()) {
      for (const [key, source] of ɵtmWidgetSources(tile.report?.parameters ?? [], tile.settings, this.model().parameters)) {
        if (source === undefined || 'value' in source) {
          continue;
        }
        const echo = result?.arguments.find((argument) => argument.key.toLowerCase() === key.toLowerCase());
        const text = echo?.source === 'Default' && echo.value !== undefined ? JSON.stringify(echo.value) : null;
        echoes.set(source.key, echoes.has(source.key) && echoes.get(source.key) !== text ? null : text);
      }
    }
    return Object.fromEntries([...echoes].flatMap(([key, text]) => (text === null ? [] : [[key, JSON.parse(text) as TmJson]])));
  });

  /** What the parameter bar edits: the dashboard's parameters and the supplied arguments. */
  protected readonly source: ɵTmReportBarSource = {
    mode: signal<TmReportHostMode>('page').asReadonly(),
    ɵfields: computed(() => this.model().parameters as readonly TmReportParameter[]),
    args: this.args,
    ɵeffective: this.#effective,
    ɵinvalid: signal<readonly string[]>([]).asReadonly(),
    ɵbar: signal(null),
    ɵplaceholder: computed(() => this.text('reportDefault')),
    setArgs: (patch) => this.#commit(patch),
    ɵreset: () => this.#commit(Object.fromEntries(Object.keys(untracked(this.args)).map((key) => [key, null]))),
    run: () => this.grid()?.refreshAll(),
  };

  /** Registers its glyphs and strings, reads the arguments, and registers its actions, page context, page state and telemetry. */
  constructor() {
    // --- The entry point's strings and glyphs, which the editor's tiles and gallery read even where no grid renders, as on a new dashboard ---
    tmPrepareDashboards();

    // --- The glyphs the page draws that the app has not registered ---
    const icons = inject(TmIconRegistry);
    const missing = Object.entries(ICONS).filter(([name]) => icons.get(name) === undefined);
    if (missing.length > 0) {
      icons.register(Object.fromEntries(missing));
    }

    // --- The report codec, then the arguments once the record is read ---
    this.#loadCodec();
    effect(() => {
      const codec = this.#codec();
      const known = this.details.mode() === 'create' || this.details.entity() !== undefined;
      if (codec !== null && known && untracked(this.#args) === null) {
        untracked(() => this.#open(codec));
      }
    });
    // --- The bar's own chunk, which a dashboard without parameters never loads ---
    let barAsked = false;
    effect(() => {
      const codec = this.#codec();
      this.#barAttempts();
      if (codec !== null && !barAsked && this.model().parameters.length > 0) {
        barAsked = true;
        // A failed load is said in the body's place, and Try again asks again.
        codec.bar().then(
          (bar) => this.barComponent.set(bar),
          (error: unknown) => {
            barAsked = false;
            this.#fail(error);
          },
        );
      }
    });

    // --- The URL's query, which present mode and the arguments follow ---
    const subscription = this.#router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.#query.set(this.#queryOf(event.urlAfterRedirects));
      }
    });
    this.#destroyRef.onDestroy(() => subscription.unsubscribe());
    // --- A link to this dashboard followed while the page shows: with `p.*`, the URL defines every
    // parameter again, and the page's own writes read back as the same values; without, the page
    // keeps its arguments and writes them back, so the address, Copy link and a pin keep them ---
    effect(() => {
      const query = this.#query();
      untracked(() => {
        const codec = this.#codec();
        const args = this.#args();
        const parameters = this.model().parameters as readonly TmReportParameter[];
        if (codec === null || args === null || parameters.length === 0 || this.#path(this.#router.url) !== this.#opened) {
          return;
        }
        const fromUrl = codec.from(query, parameters);
        if (fromUrl === null) {
          if (Object.keys(args).length > 0) {
            this.#writeUrl();
          }
        } else if (!sameArgs(supplied(fromUrl), args)) {
          this.#args.set(supplied(fromUrl));
        }
      });
    });

    this.#registerActions(this.#registerContext());
    this.#editMode();
    this.#presentMode();
    this.#watchTiles();
    this.#destroyRef.onDestroy(() => this.#remember());
  }

  /**
   * A string under `tm.dashboardPage`.
   *
   * @param key - Its key.
   * @returns The text.
   */
  protected text(key: string): string {
    return this.#l10n.ɵtext(`tm.dashboardPage.${key}`)();
  }

  /** Offline's Try again: loads the failed part again, or the document after a module that failed. */
  protected retry(): void {
    const failure = this.failed();
    if (failure === null) {
      return;
    }
    this.#chunks.retry(failure, () => {
      this.failed.set(null);
      if (untracked(this.#codec) === null) {
        this.#loadCodec();
      } else {
        this.#barAttempts.update((attempts) => attempts + 1);
      }
    });
  }

  /** Loads the report entry point's codec and bar loader; a failure shows in the body's place. */
  #loadCodec(): void {
    this.#chunks.reports().then(
      (reports) => this.#codec.set({ from: reports.tmReportArgsFromUrl, to: reports.tmReportArgsToUrl, bar: reports.ɵtmReportParameterBar }),
      (error: unknown) => this.#fail(error),
    );
  }

  /**
   * Shows a failed load once the worker's update check says why.
   *
   * @param error - What the load rejected with.
   */
  #fail(error: unknown): void {
    void this.#chunks.failure(error, 'tm-dashboard-page').then((failure) => this.failed.set(failure));
  }

  /**
   * Brings the user to the bar's field of a dashboard parameter, as a
   * waiting tile's "Fill in" does. Internal: the page provides itself to
   * its tiles' bodies for it.
   *
   * @param key - The dashboard parameter's key.
   */
  fillIn(key: string): void {
    untracked(this.source.ɵbar)?.fillIn([key]);
  }

  // ---------------------------------------------------------------------------
  // Arguments
  // ---------------------------------------------------------------------------

  /**
   * Reads the supplied arguments as the page opens: the URL's, where any
   * `p.*` key defines every parameter, else the page state's, else the
   * remembered values, else none. A return's held tiles are read with them;
   * each tile's body shows its held result only when it sends the arguments
   * the result ran with.
   *
   * @param codec - The report codec.
   */
  #open(codec: TmCodec): void {
    const parameters = this.model().parameters as readonly TmReportParameter[];
    const id = this.id();
    const key = this.#stateKey();
    const memory = key === null ? undefined : this.#pageState.recall<TmDashboardPageMemory>(key);
    const values = id === null || parameters.length === 0 ? null : this.#valuesKey(id);
    const fromUrl = parameters.length === 0 ? null : codec.from(this.#query(), parameters);
    this.#args.set(supplied(fromUrl ?? memory?.args ?? (values === null ? {} : this.#preferences.get(values)().args)));
    this.#opened = this.#path(this.#router.url);

    // --- A return: every held result shows at once, unless its tile now sends other arguments than it
    // ran with, which the tile's body decides; a stale entry, or an old result that nothing refreshes, runs once shown ---
    if (memory !== undefined && key !== null) {
      const stale = this.#pageState.isStale(key);
      // Remembered again, so a stale mark set from here on is this visit's: the mark read above is spent.
      this.#pageState.remember(key, memory, { shows: shownBy(memory.held) });
      const model = this.model();
      const now = this.#now();
      const held: Record<string, TmHeldTile> = {};
      let reruns = 0;
      for (const widget of model.widgets) {
        const tile = memory.held[widget.key];
        if (tile === undefined) {
          continue;
        }
        const interval = widget.refreshMinutes ?? model.refreshMinutes;
        const rerun = stale || (interval === null && now - tile.endedAt > HELD_FRESH_MS);
        reruns += rerun ? 1 : 0;
        held[widget.key] = rerun ? { ...tile, rerun } : tile;
      }
      this.held.set(held);
      if (reruns > 0) {
        this.#telemetry.event('tm.dashboard.refreshed', { trigger: 'resume', tiles: ɵtmTileBucket(reruns) });
      }
      this.#restoreScroll(memory.scroll);
    }
    if (fromUrl === null) {
      this.#writeUrl();
    }
  }

  /**
   * Commits the bar's change: the keys it names are replaced, a `null` or
   * empty value unsetting its parameter; every tile the change feeds runs
   * again, and the URL and the remembered values follow.
   *
   * @param patch - The values, by the dashboard parameters' keys.
   */
  #commit(patch: TmReportArgs): void {
    const parameters = untracked(this.model).parameters;
    const next: Record<string, TmJson> = { ...untracked(this.args) };
    for (const [name, value] of Object.entries(patch)) {
      // Each key in the declared spelling, so one parameter never holds two values.
      const key = parameters.find((parameter) => parameter.key.toLowerCase() === name.toLowerCase())?.key ?? name;
      delete next[key];
      if (value !== null && value !== '') {
        next[key] = value;
      }
    }
    this.#args.set(next);
    this.#writeUrl();
    const id = untracked(this.id);
    if (id !== null) {
      const values = this.#valuesKey(id);
      if (Object.keys(next).length === 0) {
        this.#preferences.reset(values);
      } else {
        this.#preferences.set(values, { v: 1, args: next });
      }
    }
    const fed = untracked(this.#reports).filter(({ tile }) =>
      ɵtmWidgetSources(tile.report?.parameters ?? [], tile.settings, parameters).some(
        ([, source]) => source !== undefined && !('value' in source) && Object.keys(patch).some((name) => name.toLowerCase() === source.key.toLowerCase()),
      ),
    ).length;
    if (fed > 0) {
      this.#telemetry.event('tm.dashboard.refreshed', { trigger: 'parameter', tiles: ɵtmTileBucket(fed) });
    }
  }

  /** Writes the supplied arguments to the URL as `p.*`, replacing the entry; an unset parameter is absent. */
  #writeUrl(): void {
    const codec = this.#codec();
    const parameters = untracked(this.model).parameters as readonly TmReportParameter[];
    if (codec === null || parameters.length === 0) {
      return;
    }
    const tree = this.#router.parseUrl(this.#router.url);
    const query: Record<string, string> = Object.fromEntries(Object.entries(tree.queryParams).filter(([name]) => !name.startsWith('p.')));
    for (const [name, text] of codec.to(untracked(this.args), parameters)) {
      query[name] = text;
    }
    if (new URLSearchParams(query).toString() !== new URLSearchParams(tree.queryParams).toString()) {
      tree.queryParams = query;
      void this.#router.navigateByUrl(tree, { replaceUrl: true });
    }
  }

  /**
   * The remembered values' key of a dashboard.
   *
   * @param id - The dashboard's id.
   * @returns The key.
   */
  #valuesKey(id: number): TmPreferenceKey<TmDashboardValues> {
    let key = valueKeys.get(id);
    if (key === undefined) {
      key = tmPreferenceKey<TmDashboardValues>(`dashboard.${String(id)}.params`, 'write-behind', NO_VALUES, dashboardValues);
      valueKeys.set(id, key);
    }
    return key;
  }

  /**
   * A URL's query.
   *
   * @param url - The URL, as the router writes it.
   * @returns Its query.
   */
  #queryOf(url: string): URLSearchParams {
    const at = url.indexOf('?');
    return new URLSearchParams(at < 0 ? '' : url.slice(at + 1).split('#', 1)[0]);
  }

  /**
   * A URL's path, without its query and fragment.
   *
   * @param url - The URL, as the router writes it.
   * @returns Its path.
   */
  #path(url: string): string {
    return url.split(/[?#]/, 1)[0]!;
  }

  // ---------------------------------------------------------------------------
  // Page state
  // ---------------------------------------------------------------------------

  /**
   * Where the page remembers its tiles: apart from the details host's own snapshot.
   *
   * @returns The key; `null` while the dashboard has no id.
   */
  #stateKey(): TmPageStateKey | null {
    const id = untracked(this.id);
    return id === null ? null : tmPageStateKey(this.#urls.page(`dashboards/${String(id)}/tiles`));
  }

  /** Remembers the arguments, each report tile's result and view, and the scroll, as the page is left. */
  #remember(): void {
    const key = this.#stateKey();
    const surface = untracked(this.#surface);
    if (key === null || untracked(this.#args) === null || surface === undefined) {
      return;
    }
    // What each report tile shows, on the grid or the editor: its result, view and the end of its last run.
    const held = Object.fromEntries(
      untracked(surface.ɵtileViews).flatMap((view) => {
        const tile = view.ɵheld();
        return tile === undefined ? [] : [[view.tile().key, tile]];
      }),
    );
    const memory: TmDashboardPageMemory = { args: untracked(this.args), held, scroll: this.#scroller()?.scrollTop ?? 0 };
    // A write that marked the entry stale during this visit keeps it stale; a report's write, or one to the rows a tile shows, marks it too.
    this.#pageState.remember(key, memory, { keepStale: true, shows: shownBy(held) });
  }

  /**
   * Restores the body's scroll once the grid has rendered its tiles.
   *
   * @param offset - The offset, in pixels.
   */
  #restoreScroll(offset: number): void {
    if (offset <= 0) {
      return;
    }
    const restore = effect(() => {
      if (this.grid() !== undefined) {
        const scroller = this.#scroller();
        if (scroller !== null && scroller.scrollTop === 0) {
          scroller.scrollTop = offset;
        }
        restore.destroy();
      }
    }, { injector: this.#injector });
  }

  /**
   * The element the body scrolls in: the page's nearest scrolling ancestor.
   *
   * @returns The element; `null` when none scrolls.
   */
  #scroller(): HTMLElement | null {
    const view = this.#document.defaultView;
    for (let element = this.#element.parentElement; element !== null; element = element.parentElement) {
      const overflow = view?.getComputedStyle(element).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') {
        return element;
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Actions and the page context
  // ---------------------------------------------------------------------------

  /**
   * Makes registrations while a condition holds, and ends them when it stops holding.
   *
   * @param shown - Whether the registrations belong on the page now.
   * @param make - Makes them, ended by the lifetime it is given.
   */
  #while(shown: Signal<boolean>, make: (destroyRef: DestroyRef) => void): void {
    const parent = inject(EnvironmentInjector);
    let scope: EnvironmentInjector | null = null;
    effect(() => {
      const on = shown();
      untracked(() => {
        if (on && scope === null) {
          // A scope of its own, whose end ends the registrations.
          scope = createEnvironmentInjector([], parent);
          make(scope.get(DestroyRef));
        } else if (!on && scope !== null) {
          scope.destroy();
          scope = null;
        }
      });
    });
    this.#destroyRef.onDestroy(() => scope?.destroy());
  }

  /**
   * Registers a page action while a condition holds, and removes it when it stops holding.
   *
   * @param shown - Whether the action belongs on the page now.
   * @param action - The action.
   */
  #registerWhile(shown: Signal<boolean>, action: TmPageActionInput): void {
    this.#while(shown, (destroyRef) => this.#actions.register(action, destroyRef));
  }

  // The dashboard page's own actions (spec 0035 §12.2, §12.4).
  /**
   * Registers the page's own actions: Share, Present, Refresh and Copy link;
   * and while presenting, the page context again in a page scope of its own
   * with present mode's two actions alone, so it stands over the host's
   * actions and their shortcuts, Edit's F2 among them.
   *
   * @param context - The `dashboard` page context.
   */
  #registerActions(context: TmPageContext): void {
    const done = { outcome: 'done' } as const;
    const viewing = computed(() => this.details.mode() === 'view' && !this.presenting());

    // --- Share: unless the record refuses both share and publish ---
    const refused = this.details.refused;
    this.#registerWhile(
      computed(() => viewing() && this.details.entity() !== undefined && (refused()['action:share'] === undefined || refused()['action:publish'] === undefined)),
      {
        id: 'dashboard.share',
        labelKey: 'tm.dashboardPage.share',
        icon: 'share-2',
        group: 'primary',
        order: 10,
        invoke: async () => {
          const id = untracked(this.id);
          if (id !== null) {
            const outcome = await this.#injector.get(TmEntityActions).dialog('core.Dashboard', 'share', [id]);
            // The dialog's last run changed the grants: the record and its extras are read again.
            if (outcome !== null && outcome.kind === 'entities') {
              this.details.refresh({ quiet: true });
            }
          }
          return done;
        },
      },
    );

    // --- Present ---
    this.#registerWhile(viewing, {
      id: 'dashboard.present',
      labelKey: 'tm.dashboardPage.present',
      icon: 'presentation',
      group: 'primary',
      order: 20,
      invoke: () => {
        this.#present();
        return Promise.resolve(done);
      },
    });

    // --- Refresh: the record read again, and every tile cleared and run ---
    this.#registerWhile(viewing, {
      id: 'dashboard.refresh',
      labelKey: 'tm.dashboardPage.refresh',
      icon: 'refresh-cw',
      group: 'primary',
      order: 25,
      invoke: () => {
        this.#refresh();
        return Promise.resolve(done);
      },
    });

    // --- Copy link: the address with its p.* arguments, announced ---
    this.#registerWhile(computed(() => !this.presenting()), {
      id: 'dashboard.copy-link',
      labelKey: 'tm.dashboardPage.copyLink',
      group: 'menu',
      order: 4,
      invoke: () => {
        this.#copyLink();
        return Promise.resolve(done);
      },
    });

    // --- Present mode's page scope: the newest routed context while presenting, so the action bar shows
    // its two actions alone and only their shortcuts are live; its end gives the host's back ---
    const present = createEnvironmentInjector([provideTmPageScope()], inject(EnvironmentInjector));
    this.#destroyRef.onDestroy(() => present.destroy());
    const presentActions = present.get(TmPageActions);
    this.#while(this.presenting, (destroyRef) => present.get(TmPageContexts).register(context, destroyRef));

    // --- Present mode's two: Full screen, while the document is not and may be; Exit presentation, on Escape too ---
    this.#while(computed(() => this.presenting() && !this.#fullscreen() && this.#document.fullscreenEnabled === true), (destroyRef) =>
      presentActions.register(
        {
          id: 'dashboard.fullscreen',
          labelKey: 'tm.dashboardPage.fullscreen',
          icon: 'maximize',
          group: 'primary',
          order: 10,
          invoke: async () => {
            this.#enteredFullscreen = await this.#requestFullscreen();
            return done;
          },
        },
        destroyRef,
      ),
    );
    this.#while(this.presenting, (destroyRef) =>
      presentActions.register(
        {
          id: 'dashboard.exit-presentation',
          labelKey: 'tm.dashboardPage.exitPresentation',
          icon: 'x',
          group: 'primary',
          order: 20,
          shortcut: 'Escape',
          invoke: () => {
            this.#exit();
            return Promise.resolve(done);
          },
        },
        destroyRef,
      ),
    );
  }

  /** Refreshes the dashboard: the record read again, and every tile cleared and run, announced politely. */
  #refresh(): void {
    const announcer = this.#injector.get(LiveAnnouncer);
    void announcer.announce(this.text('refreshing'), 'polite');
    this.details.refresh();
    const grid = untracked(this.grid);
    grid?.refreshAll();
    const tiles = grid === undefined ? 0 : untracked(grid.tiles).length;
    this.#telemetry.event('tm.dashboard.refreshed', { trigger: 'force', tiles: ɵtmTileBucket(Math.max(tiles, 1)) });
    // "Dashboard updated" once the record and every tile have settled after something started.
    let started = false;
    const watch = effect(() => {
      const busy = this.details.status() === 'loading' || (this.grid()?.tiles() ?? []).some((tile) => tile.status === 'loading');
      if (busy) {
        started = true;
      } else if (started) {
        void announcer.announce(this.text('refreshed'), 'polite');
        watch.destroy();
      }
    }, { injector: this.#injector });
  }

  /**
   * Copies the page's address to the clipboard and says whether it was
   * copied. The write starts synchronously, inside the gesture that asked
   * for it, as the clipboard requires.
   */
  #copyLink(): void {
    const view = this.#document.defaultView;
    let written: Promise<void>;
    try {
      written = view!.navigator.clipboard.writeText(view!.location.href);
    } catch (error) {
      // No clipboard here, such as on an insecure origin.
      written = Promise.reject(error);
    }
    const say = (key: 'linkCopied' | 'linkCopyFailed'): void => void this.#injector.get(LiveAnnouncer).announce(this.text(key), 'polite');
    written.then(
      () => say('linkCopied'),
      () => say('linkCopyFailed'),
    );
  }

  /**
   * Registers the `dashboard` page context, which stands over the host's `details` one.
   *
   * @returns The context.
   */
  #registerContext(): TmPageContext {
    const context: TmPageContext = {
      kind: 'dashboard',
      entity: 'core.Dashboard',
      routeTemplate: '/:t/dashboards/:id',
      title: this.title,
      status: computed(() => this.details.status()),
      state: computed(() => {
        // The tiles of whichever shows them: the grid, or the editor while editing.
        const surface = this.#surface();
        const types = new Map((surface?.ɵtileViews() ?? []).map((view) => [view.tile().key, view.tile().type]));
        return {
          dashboard: this.id(),
          mode: this.details.mode(),
          // Unsaved edits, as the details host's own context says them: a reload, such as the recovery's, waits for them.
          dirty: this.details.dirty(),
          present: this.presenting(),
          parameters: this.args() as TmJsonObject,
          widgets: (surface?.tiles() ?? []).map((tile) => ({
            key: tile.key,
            type: types.get(tile.key) ?? null,
            title: tile.title,
            status: tile.status,
            executedAt: tile.executedAt,
          })),
        };
      }),
      errors: signal([]).asReadonly(),
      actions: signal([]).asReadonly(),
    };
    inject(TmPageContexts).register(context);
    return context;
  }

  // ---------------------------------------------------------------------------
  // Present mode
  // ---------------------------------------------------------------------------

  /** Enters present mode: `?present`, pushed so Back leaves it, with full screen and a wake lock in the same gesture. */
  #present(): void {
    this.#wantLock = true;
    const tree = this.#router.parseUrl(this.#router.url);
    tree.queryParams = { ...tree.queryParams, present: '' };
    void this.#router.navigateByUrl(tree);
    void Promise.all([this.#requestFullscreen(), this.#requestWakeLock()]).then(([fullscreen, wakeLock]) => {
      this.#enteredFullscreen = fullscreen;
      this.#telemetry.event('tm.dashboard.presented', { fullscreen, wakeLock });
    });
  }

  /**
   * Leaves present mode, pushing the URL without `present`, so Back returns
   * to the presentation as it was, arguments changed while presenting
   * included; the mode's end exits full screen and releases the wake lock.
   */
  #exit(): void {
    const tree = this.#router.parseUrl(this.#router.url);
    tree.queryParams = Object.fromEntries(Object.entries(tree.queryParams).filter(([name]) => name !== 'present'));
    void this.#router.navigateByUrl(tree);
  }

  /**
   * Asks for full screen on the document's root, so overlays stay visible.
   *
   * @returns Whether the document went full screen.
   */
  async #requestFullscreen(): Promise<boolean> {
    try {
      await this.#document.documentElement.requestFullscreen();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Asks for a screen wake lock; a refusal is silent.
   *
   * @returns Whether the lock is held.
   */
  async #requestWakeLock(): Promise<boolean> {
    try {
      const lock = await this.#document.defaultView?.navigator.wakeLock?.request('screen');
      if (lock === undefined) {
        return false;
      }
      // Present mode ended while the lock was asked for.
      if (!this.#wantLock) {
        await lock.release();
        return false;
      }
      this.#wakeLock = lock;
      return true;
    } catch {
      return false;
    }
  }

  /** Follows present mode: the immersive frame, the emptied menu, full screen's end, the wake lock and the pointer. */
  #presentMode(): void {
    const shell = inject(TmShell);
    const bar = inject(ɵTM_PAGE_ACTION_BAR_HOST, { optional: true });
    const root = this.#document.documentElement;

    // --- The shell's rows away while presenting ---
    effect(() => shell.setImmersive(this.presenting(), this.#destroyRef));

    // --- The More actions menu emptied while presenting, and given back after ---
    let kept: Signal<readonly TmMenuGroup[]> | null = null;
    if (bar !== null) {
      effect(() => {
        const menu = bar.menu();
        const presenting = this.presenting();
        untracked(() => {
          if (presenting && menu !== NO_MENU) {
            kept = menu;
            bar.menu.set(NO_MENU);
          } else if (!presenting && menu === NO_MENU) {
            bar.menu.set(kept);
            kept = null;
          }
        });
      });
      this.#destroyRef.onDestroy(() => {
        if (bar.menu() === NO_MENU) {
          bar.menu.set(kept);
        }
      });
    }

    // --- Full screen as it changes; leaving it ends present mode when the mode began with it ---
    this.#fullscreen.set(this.#document.fullscreenElement != null);
    const fullscreenChanged = (): void => {
      const on = this.#document.fullscreenElement != null;
      this.#fullscreen.set(on);
      if (!on && this.#enteredFullscreen && untracked(this.presenting)) {
        this.#enteredFullscreen = false;
        this.#exit();
      }
    };
    this.#document.addEventListener('fullscreenchange', fullscreenChanged);

    // --- The wake lock again when the document is visible ---
    const visibilityChanged = (): void => {
      if (this.#document.visibilityState === 'visible' && this.#wantLock && this.#wakeLock?.released !== false) {
        void this.#requestWakeLock();
      }
    };
    this.#document.addEventListener('visibilitychange', visibilityChanged);

    // --- The pointer hides after 3 s without movement while presenting ---
    let timer: ReturnType<typeof setTimeout> | undefined;
    const moved = (): void => {
      root.removeAttribute('data-tm-pointer-hidden');
      clearTimeout(timer);
      timer = setTimeout(() => root.setAttribute('data-tm-pointer-hidden', ''), POINTER_MS);
    };

    // --- Entering and leaving: the pointer's watch, and on leaving, full screen and the wake lock ---
    effect(() => {
      const presenting = this.presenting();
      untracked(() => {
        if (presenting) {
          this.#document.addEventListener('pointermove', moved);
          moved();
        } else {
          this.#leave(moved);
          clearTimeout(timer);
        }
      });
    });
    this.#destroyRef.onDestroy(() => {
      this.#document.removeEventListener('fullscreenchange', fullscreenChanged);
      this.#document.removeEventListener('visibilitychange', visibilityChanged);
      this.#leave(moved);
      clearTimeout(timer);
    });
  }

  /**
   * Ends present mode's effects: the pointer's watch, full screen and the wake lock.
   *
   * @param moved - The pointer's listener.
   */
  #leave(moved: () => void): void {
    this.#document.removeEventListener('pointermove', moved);
    this.#document.documentElement.removeAttribute('data-tm-pointer-hidden');
    this.#enteredFullscreen = false;
    this.#wantLock = false;
    if (this.#document.fullscreenElement != null) {
      void this.#document.exitFullscreen().catch(() => undefined);
    }
    void this.#wakeLock?.release().catch(() => undefined);
    this.#wakeLock = null;
  }

  // ---------------------------------------------------------------------------
  // Edit mode
  // ---------------------------------------------------------------------------

  /**
   * Loads the editor's chunk, once; Edit's menu entry, the More menu that
   * holds it and the empty state's Add widgets ask for it ahead of the
   * click. Internal: the template's prefetch calls it.
   *
   * @returns The editor's component.
   */
  prefetch(): Promise<Type<unknown>> {
    // A failed load is forgotten, so the next ask, a hover's or Edit's, loads again.
    this.#editorChunk ??= this.ɵloadEditor().catch((error: unknown) => {
      this.#editorChunk = null;
      throw error;
    });
    return this.#editorChunk;
  }

  /**
   * Loads the editor's chunk. Internal: a test stands in for the network.
   *
   * @returns The editor's component.
   */
  ɵloadEditor = (): Promise<Type<unknown>> =>
    ɵtmWithStrings(() => import('./tm-dashboard-editor').then((module) => module.TmDashboardEditor as Type<unknown>), 'dashboardEditor');

  // spec 0035 §13
  /**
   * Swaps the editor in for the grid in edit and create mode: its chunk
   * loads ahead of Edit's click, on the pointer or focus
   * reaching the More menu or Edit; each side hands the other what its
   * tiles show, so neither runs a tile again.
   */
  #editMode(): void {
    // --- The chunk, ahead of Edit: the More menu's trigger and Edit's entry, while the record may be edited ---
    const ahead = (event: Event): void => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-tm-action="details.edit"], .tm-page-action-bar__more') != null && untracked(this.details.can.edit)) {
        void this.prefetch().catch(() => undefined);
      }
    };
    this.#document.addEventListener('pointerover', ahead, true);
    this.#document.addEventListener('focusin', ahead, true);
    this.#destroyRef.onDestroy(() => {
      this.#document.removeEventListener('pointerover', ahead, true);
      this.#document.removeEventListener('focusin', ahead, true);
    });

    // --- The swap: the side that leaves hands over what its tiles show; the editor loads when first needed ---
    let editing: boolean | null = null;
    effect(() => {
      const now = this.details.mode() !== 'view';
      untracked(() => {
        if (editing !== null && now !== editing) {
          const editor = this.editorOutlet()?.componentInstance as { ɵheld?: () => Readonly<Record<string, TmHeldTile>> } | null | undefined;
          const grid = this.grid();
          const held = now
            ? grid === undefined
              ? null
              : Object.fromEntries(
                  untracked(grid.ɵtileViews).flatMap((view) => {
                    const tile = view.ɵheld();
                    return tile === undefined ? [] : [[untracked(view.tile).key, tile]];
                  }),
                )
            : (editor?.ɵheld?.() ?? null);
          if (held !== null) {
            this.held.set(held);
          }
        }
        editing = now;
        if (now && this.editor() === null) {
          // A failed load is said, and the next edit asks for the chunk again.
          this.prefetch().then(
            (component) => this.editor.set(component),
            () => void this.#injector.get(LiveAnnouncer).announce(this.text('editorFailed'), 'assertive'),
          );
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Telemetry
  // ---------------------------------------------------------------------------

  /** Reports the visit's timing once every tile has settled, and each tile's notable state once per visit. */
  #watchTiles(): void {
    const timer = inject(ɵTmLaunchTimer);
    const reported = new Set<string>();
    let opened = false;
    effect(() => {
      const tiles: readonly TmTileState[] = this.#surface()?.tiles() ?? [];
      untracked(() => {
        // --- Each tile's waiting, not-available, denied and stale state, once per tile per visit ---
        for (const tile of tiles) {
          const state = tile.stale ? 'stale' : tile.status === 'unavailable' ? 'not-available' : tile.status === 'waiting' || tile.status === 'denied' ? tile.status : null;
          if (state !== null && !reported.has(`${tile.key} ${state}`)) {
            reported.add(`${tile.key} ${state}`);
            this.#telemetry.event('tm.dashboard.tile-state', { state });
          }
        }
        // --- The route's start to every tile settled ---
        if (!opened && tiles.length > 0 && tiles.every((tile) => tile.status !== 'loading')) {
          opened = true;
          const denied = tiles.filter((tile) => tile.status === 'denied').length;
          this.#telemetry.timing('tm.dashboard.opened', Math.round(performance.now() - timer.ɵpage.at), {
            widgets: ɵtmTileBucket(tiles.length),
            parameters: this.model().parameters.length > 0,
            denied: denied === 0 ? '0' : '1+',
            outcome: tiles.some((tile) => tile.status === 'error') ? 'error' : 'ok',
          });
        }
      });
    });
  }
}
