// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { DOCUMENT, NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  EnvironmentInjector,
  forwardRef,
  inject,
  input,
  linkedSignal,
  model,
  output,
  resource,
  signal,
  untracked,
  ViewEncapsulation,
  type InputSignal,
  type ModelSignal,
  type OutputEmitterRef,
  type Signal,
  type Type,
} from '@angular/core';
import {
  TM_APP_DECLARATIONS,
  TM_NOW,
  TmApi,
  TmApiError,
  TmEntities,
  TmLocalization,
  TmTelemetry,
  type TmCodedReportMetadata,
  type TmCodedReportPatch,
  type TmJson,
  type TmJsonObject,
  type TmReadOptions,
  type TmReportArgs,
  type TmReportColumn,
  type TmReportDocument,
  type TmReportKind,
  type TmReportParameter,
  type TmReportRef,
  type TmReportResult,
  type TmReportTerm,
} from '@tellma/core';
import { ɵTM_DETAILS_CONTEXT } from '@tellma/core/details';
import { TmErrorPresenter, TmErrorState, type TmErrorView } from '@tellma/core/errors';
import type { TmPageStateKey } from '@tellma/core/memory';
import { TM_UI_TRANSLATE, TmL10n } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmPager } from '@tellma/core-ui/pager';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSkeleton } from '@tellma/core-ui/skeleton';
import { TmTooltip } from '@tellma/core-ui/tooltip';

import {
  TM_REPORT_HOST,
  type TmReportDrillEvent,
  type TmReportExpansion,
  type TmReportHostMode,
  type TmReportOverlay,
  type TmReportRefresh,
} from './tm-report-context';
import { ɵTmReportFormat } from './tm-report-format';
import { ɵtmReportProblem, type ɵTmReportMeasureFailure, type ɵTmReportProblem } from './tm-report-problems';
import { tmPrepareReports } from './tm-report-setup';
import { ɵTmReportTable } from './tm-report-table';

// The report host (spec 0034 §3): one report run through one resource(),
// keyed by the report, the bound arguments, the supplied arguments, the
// generation and the page, so a new key aborts the run in flight and leaving
// aborts it through the resource's own destruction. The output shows one
// state at a time in its own box (§3.3); `refresh` decides how a pending run
// looks (§3.4); the renderer follows the result's kind (§3.5). The run's
// outcome is applied by the loader itself, so a superseded or cancelled run
// never touches the held result.

/** The rows a list's page holds. */
const LIST_TAKE = 200;
/**
 * The rows a summary's page holds, so every summary with `top` fits on one
 * page and can show its totals. A stored report whose kind the host does not
 * know yet asks for this page too: a list then shows its first 1,000 rows,
 * and a pivot or a chart ignores paging.
 */
const SUMMARY_TAKE = 1000;
/** How long a run goes before Cancel shows, in milliseconds. */
const SLOW_MS = 2000;
/** The skeleton table's rows. */
const SKELETON_ROWS = 12;

/** The counter that names unnamed inline reports' grids, each per instance. */
let unnamed = 0;

/** One run as the resource keys it. */
interface TmRunRequest {
  /** The report. */
  readonly report: TmReportRef;
  /** The arguments sent: the supplied ones under the bound ones. */
  readonly args: TmReportArgs;
  /** The generation, so the same arguments run again. */
  readonly generation: number;
  /** The rows skipped, for a list or a summary. */
  readonly skip: number;
  /** The rows asked for; `undefined` takes the kind's page size when the run starts. */
  readonly take: number | undefined;
  /** Whether the run is a background one, which stamps no activity. */
  readonly background: boolean;
}

/** The page a run asks for: the rows it skips and the rows it takes. */
interface TmPage {
  /** The rows skipped. */
  readonly skip: number;
  /** The rows asked for. */
  readonly take: number;
}

/** How the latest trigger wants its run to look and travel. */
interface TmTrigger {
  /** Whether the held output stays unchanged, with no indicator, until the run lands. */
  readonly quiet: boolean;
  /** Whether the run is a background one. */
  readonly background: boolean;
  /** What started the run, as its timing names it. */
  readonly name: 'open' | 'arguments' | 'refresh' | 'silent';
}

/** A run in flight, as its timing reads it. */
interface TmRunStart {
  /** The run. */
  readonly request: TmRunRequest;
  /** When it started, from `performance.now()`. */
  readonly at: number;
  /** What started it. */
  readonly trigger: TmTrigger['name'];
}

/** A coded report as the app's declarations hold it: the server's entry with the features' patches. */
type TmCodedEntry = TmCodedReportMetadata & TmCodedReportPatch;

/** What the output shows. */
type TmHostView =
  | { readonly kind: 'skeleton'; readonly shape: 'table' | 'block' }
  | {
      readonly kind: 'output';
      readonly result: TmReportResult;
      readonly reloading: boolean;
      readonly empty: boolean;
      /** A coded report's own component, in place of the built-in renderer. */
      readonly component: Type<unknown> | null;
    }
  | { readonly kind: 'component'; readonly component: Type<unknown> }
  | {
      readonly kind: 'state';
      readonly state: 'waiting' | 'not-saved' | 'too-much' | 'needs-fixing' | 'measure' | 'cancelled';
      readonly icon: string;
      readonly heading: string;
      readonly message: string;
      readonly action: 'run-again' | null;
    }
  | { readonly kind: 'error'; readonly view: TmErrorView };

/** The footer's parts. */
interface TmFooter {
  /** The row range and count; `null` when the mode or the result shows none. */
  readonly rows: string | null;
  /** The run's time, as a `<time>` names it. */
  readonly at: string;
  /** "Updated {time}". */
  readonly updated: string;
  /** The stale marker's accessible name; `null` while the shown result is current. */
  readonly stale: string | null;
  /** The stale marker's tooltip: the failed refresh's trace id, to quote to support; `null` without one. */
  readonly reference: string | null;
  /** The note on omitted totals; `null` when the totals show or none were asked for. */
  readonly totalsOmitted: string | null;
  /** The pager, past one page. */
  readonly pager: { readonly page: number; readonly size: number; readonly total: number | null; readonly capped: boolean } | null;
}

/**
 * Whether an argument holds no value: `null`, absent or empty text.
 *
 * @param value - The argument.
 * @returns Whether it is empty.
 */
function blank(value: TmJson | undefined): boolean {
  return value === null || value === undefined || value === '';
}

/**
 * Whether a parameter takes a default when its argument is omitted.
 *
 * @param parameter - The parameter.
 * @returns Whether it has one.
 */
function defaulted(parameter: TmReportParameter): boolean {
  return parameter.hasDefault === true || (parameter.default !== undefined && parameter.default !== '');
}

/**
 * The kind a document's one block names.
 *
 * @param document - The document.
 * @returns The kind, or `undefined` when it names none.
 */
function kindOfDocument(document: TmReportDocument | undefined): TmReportKind | undefined {
  return document?.list ? 'List' : document?.summary ? 'Summary' : document?.pivot ? 'Pivot' : document?.chart ? 'Chart' : undefined;
}

/**
 * The term a document pointer names, such as `/pivot/measures/1`.
 *
 * @param document - The document.
 * @param pointer - The JSON pointer.
 * @returns The term; `null` when the pointer names none.
 */
function termAt(document: TmReportDocument, pointer: string): TmReportTerm | null {
  let at: unknown = document;
  for (const step of pointer.split('/').slice(1)) {
    at = at !== null && typeof at === 'object' ? (at as Record<string, unknown>)[step.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined;
  }
  return at !== null && typeof at === 'object' && !Array.isArray(at) ? (at as TmReportTerm) : null;
}

/**
 * The result column of the term a document pointer names: the result lists
 * one column per term in document order, a pivot's measures after its
 * dimensions and attributes.
 *
 * @param result - The result.
 * @param pointer - The JSON pointer.
 * @returns The column; `undefined` when the pointer names none.
 */
function columnAt(result: TmReportResult, pointer: string): TmReportColumn | undefined {
  const table = /^\/(?:list|summary)\/columns\/(\d+)$/.exec(pointer);
  if (table !== null) {
    return result.columns[Number(table[1])];
  }
  const measures = result.columns.filter((column) => column.role === 'Measure');
  const pivot = /^\/pivot\/measures\/(\d+)$/.exec(pointer);
  if (pivot !== null) {
    return measures[Number(pivot[1])];
  }
  return pointer === '/chart/measure' ? measures[0] : undefined;
}

/**
 * Whether two references name the same report: a stored one by its id, a
 * coded one by its key, an inline one by its declaration.
 *
 * @param a - One reference.
 * @param b - The other.
 * @returns Whether they name the same report.
 */
function sameReport(a: TmReportRef, b: TmReportRef): boolean {
  if ('id' in a && 'id' in b) {
    return a.id === b.id;
  }
  if ('key' in a && 'key' in b) {
    return a.key === b.key;
  }
  return 'inline' in a && 'inline' in b && a.inline === b.inline && a.name === b.name;
}

/**
 * The page size of a report kind: a list's or a summary's, and a summary's
 * while the kind is unknown; none for a pivot or a chart, which do not page.
 *
 * @param kind - The kind, when known.
 * @returns The rows a page holds; `undefined` when the kind does not page.
 */
function pageSize(kind: TmReportKind | undefined): number | undefined {
  return kind === 'List' ? LIST_TAKE : kind === 'Summary' || kind === undefined ? SUMMARY_TAKE : undefined;
}

/**
 * Runs one report and renders its output, its states and its footer. Every
 * placement is a `mode` of it: a report page, a details card, a dashboard
 * tile or an assistant's answer. Whatever renders inside reads it through
 * {@link injectTmReportHost}.
 *
 * @example
 * ```html
 * <tm-details-card titleKey="Acme_Customer_SalesByMonth" flush>
 *   <tm-report-host [report]="customerSales" [parameters]="{ Customer: details.entity()?.id ?? null }" />
 * </tm-details-card>
 * ```
 */
@Component({
  selector: 'tm-report-host',
  imports: [NgComponentOutlet, TmAlert, TmButton, TmEmptyState, TmErrorState, TmIcon, TmPager, TmProgressBar, TmSkeleton, TmTooltip, ɵTmReportTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The styles are prefixed with the component's own block, so they apply to its host and its children unscoped.
  encapsulation: ViewEncapsulation.None,
  providers: [{ provide: TM_REPORT_HOST, useExisting: forwardRef(() => TmReportHost) }],
  host: {
    class: 'tm-report-host',
    '[class.tm-report-host--page]': "mode() === 'page'",
    '[class.tm-report-host--card]': "mode() === 'card'",
    '[class.tm-report-host--widget]': "mode() === 'widget'",
    '[class.tm-report-host--assistant]': "mode() === 'assistant'",
    '[attr.data-status]': 'status()',
  },
  template: `
    <!-- The output: one state at a time in its own box, so the footer never moves -->
    <div class="tm-report-host__output" [attr.aria-busy]="busy()">
      @switch (view().kind) {
        <!-- First load: the kind's skeleton -->
        @case ('skeleton') {
          <div class="tm-report-host__skeleton" role="status" [attr.aria-label]="loadingText()">
            @if (skeletonShape() === 'table') {
              <tm-skeleton shape="table" [lines]="skeletonRows" />
            } @else {
              <tm-skeleton shape="block" height="100%" />
            }
          </div>
        }
        <!-- The held output; while a foreground run is pending, dimmed and inert under the reloading bar -->
        @case ('output') {
          @let shown = output()!;
          <tm-progress-bar class="tm-report-host__bar" [active]="shown.reloading" [label]="reloadingText()" />
          <div class="tm-report-host__body" [class.tm-report-host__body--reloading]="shown.reloading" [inert]="shown.reloading">
            @if (shown.empty) {
              <tm-empty-state size="panel" icon="inbox" live="polite" data-state="no-data" [heading]="noDataText()" />
            } @else if (shown.component) {
              <!-- A coded report's own component, in place of the renderer -->
              <ng-container *ngComponentOutlet="componentView()" />
            } @else if (shown.result.kind === 'List' || shown.result.kind === 'Summary') {
              <tm-report-table [result]="shown.result" [gridId]="gridId()" [whole]="whole()" />
            }
          </div>
        }
        <!-- A coded report that fetches its own data: its component is the whole output -->
        @case ('component') {
          <div class="tm-report-host__body">
            <ng-container *ngComponentOutlet="componentView()" />
          </div>
        }
        <!-- The report's own states -->
        @case ('state') {
          @let state = stateView()!;
          <tm-empty-state size="panel" live="polite" [icon]="state.icon" [heading]="state.heading" [attr.data-state]="state.state">
            @if (state.message) {
              <p class="tm-report-host__message">{{ state.message }}</p>
            }
            @if (state.action === 'run-again') {
              <button tmButton type="button" (click)="run()">{{ runAgainText() }}</button>
            }
          </tm-empty-state>
        }
        <!-- Any other failure: the platform's error state -->
        @case ('error') {
          <tm-error-state size="panel" [view]="errorView()!" (retry)="run()" />
        }
      }

      <!-- Cancel, once a foreground run has gone on for two seconds -->
      @if (slow()) {
        <div class="tm-report-host__slow" role="status">
          <span>{{ stillRunningText() }}</span>
          <button tmButton type="button" variant="secondary" size="sm" (click)="cancel()">{{ cancelText() }}</button>
        </div>
      }

      <!-- The notice strip: one closable notice over the output's top edge -->
      @if (notice(); as text) {
        <div class="tm-report-host__notice">
          <tm-alert kind="info">
            <span class="tm-report-host__notice-row">
              <span class="tm-report-host__notice-text">{{ text }}</span>
              <button tmButton type="button" variant="ghost" size="sm" [attr.aria-label]="dismissText()" (click)="notice.set(null)">
                <tm-icon name="x" />
              </button>
            </span>
          </tm-alert>
        </div>
      }
    </div>

    <!-- The footer: one line of a fixed height in every state, so the output's box never changes;
         the rows, the run's time with its stale marker, the totals note, and the pager -->
    @if (hasFooter()) {
      <div class="tm-report-host__footer">
        @if (footer(); as foot) {
          @if (foot.rows) {
            <span class="tm-report-host__rows">{{ foot.rows }}</span>
          }
          <span class="tm-report-host__updated">
            <time [attr.datetime]="foot.at">{{ foot.updated }}</time>
            @if (foot.stale) {
              <tm-icon class="tm-report-host__stale" name="circle-alert" [label]="foot.stale" [tmTooltip]="foot.reference ?? foot.stale" />
            }
          </span>
          @if (foot.totalsOmitted) {
            <span class="tm-report-host__totals" [tmTooltip]="foot.totalsOmitted">{{ foot.totalsOmitted }}</span>
          }
          @if (foot.pager; as pager) {
            <tm-pager
              class="tm-report-host__pager"
              mode="range"
              size="sm"
              [page]="pager.page"
              (pageChange)="goTo($event)"
              [pageSize]="pager.size"
              [total]="pager.total"
              [totalIsLowerBound]="pager.capped"
            />
          }
        }
      </div>
    }
  `,
  styles: `
    .tm-report-host {
      --tm-report-height: 360px;

      display: flex;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-report-host--card {
      block-size: var(--tm-report-height);
    }

    .tm-report-host--assistant {
      --tm-report-height: 320px;

      block-size: var(--tm-report-height);
    }

    .tm-report-host--page,
    .tm-report-host--widget {
      flex: 1 1 auto;
      block-size: 100%;
    }

    .tm-report-host__output {
      position: relative;
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-report-host__skeleton,
    .tm-report-host__body {
      display: flex;
      flex: 1 1 auto;
      flex-direction: column;
      min-block-size: 0;
    }

    .tm-report-host__body--reloading {
      opacity: 0.6;
    }

    /* The reloading bar rides the output's top edge and takes no layout space. */
    .tm-report-host__bar {
      position: absolute;
      inset-block-start: 0;
      inset-inline: 0;
      z-index: 1;
    }

    .tm-report-host__message {
      margin: 0;
    }

    .tm-report-host__slow {
      position: absolute;
      inset-block-end: var(--space-3);
      inset-inline-start: 50%;
      z-index: 1;
      display: flex;
      align-items: center;
      gap: var(--space-2);
      padding: var(--space-1) var(--space-2);
      border-radius: var(--radius-md);
      background: var(--surface);
      box-shadow: var(--shadow-md);
      transform: translateX(-50%);
    }

    /* The notice strip: one 32 px row over the output's top edge. */
    .tm-report-host__notice {
      position: absolute;
      inset-block-start: 0;
      inset-inline: 0;
      z-index: 2;
      block-size: 32px;
    }

    .tm-report-host__notice .tm-alert {
      align-items: center;
      block-size: 100%;
      padding-block: 0;
      border-radius: 0;
    }

    .tm-report-host__notice-row {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
    }

    .tm-report-host__notice-text {
      flex: 1 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* One line of a fixed height, held before the first result too: its parts never wrap, and the totals note truncates. */
    .tm-report-host__footer {
      box-sizing: border-box;
      display: flex;
      flex: none;
      flex-wrap: nowrap;
      align-items: center;
      gap: var(--space-2);
      block-size: calc(var(--field-height-sm) + 2 * var(--space-1));
      padding-block: var(--space-1);
      overflow: hidden;
      color: var(--text-muted);
      font-size: var(--font-size-sm);
      white-space: nowrap;
    }

    .tm-report-host__rows,
    .tm-report-host__updated,
    .tm-report-host__pager {
      flex: none;
    }

    .tm-report-host__totals {
      flex: 0 1 auto;
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .tm-report-host__rows + .tm-report-host__updated::before,
    .tm-report-host__updated + .tm-report-host__totals::before {
      content: '·';
      margin-inline-end: var(--space-1);
    }

    .tm-report-host__updated {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1);
    }

    .tm-report-host__stale {
      --icon-size: 16px;

      color: var(--warning);
    }

    .tm-report-host__pager {
      margin-inline-start: auto;
    }
  `,
})
export class TmReportHost {
  // ---------------------------------------------------------------------------
  // Inputs and outputs
  // ---------------------------------------------------------------------------

  /** The report: a stored one by id, a coded one by key, or an inline one. */
  readonly report: InputSignal<TmReportRef> = input.required<TmReportRef>();

  /** Where the host sits, which decides what it shows and does. */
  readonly mode: InputSignal<TmReportHostMode> = input<TmReportHostMode>('card');

  /** Tells two placements of one report on a page apart; joins the grid ids. */
  readonly stateScope: InputSignal<string | undefined> = input<string | undefined>(undefined);

  /** The bound arguments: values the embedding page fixes, sent with every run and never shown. */
  readonly parameters: InputSignal<TmReportArgs | undefined> = input<TmReportArgs | undefined>(undefined);

  /** Whether the parameter bar shows; by default in page and assistant mode. */
  readonly showParameters: InputSignal<boolean | undefined> = input<boolean | undefined>(undefined);

  /** The parameters, when the page already holds them. */
  readonly declarations: InputSignal<readonly TmReportParameter[] | undefined> = input<readonly TmReportParameter[] | undefined>(undefined);

  /** The stored document, when the page already holds it: it labels a failed calculation. */
  readonly document: InputSignal<TmReportDocument | undefined> = input<TmReportDocument | undefined>(undefined);

  /** A result shown first; nothing runs until `run()` or an argument change. */
  readonly held: InputSignal<TmReportResult | undefined> = input<TmReportResult | undefined>(undefined);

  /** How a pending run looks: `silent` for a dashboard's scheduled runs. */
  readonly refresh: InputSignal<TmReportRefresh> = input<TmReportRefresh>('spinner');

  /** Whether anything drills through. */
  readonly drillable: InputSignal<boolean> = input(true);

  /** The dashboard the report shows on, sent with each run. */
  readonly dashboardId: InputSignal<number | undefined> = input<number | undefined>(undefined);

  /** In page mode, where the page state is remembered. */
  readonly stateKey: InputSignal<TmPageStateKey | undefined> = input<TmPageStateKey | undefined>(undefined);

  /** A studio's presentation edits, laid over the held result with no run. */
  readonly overlay: InputSignal<TmReportOverlay | undefined> = input<TmReportOverlay | undefined>(undefined);

  /** Whether a chart shows as its table. */
  readonly asTable: ModelSignal<boolean> = model(false);

  /** A pivot's expanded members; `undefined` for the initial expansion. */
  readonly expansion: ModelSignal<TmReportExpansion | undefined> = model<TmReportExpansion | undefined>(undefined);

  /** Emits before a drill-through opens; a listener may prevent the navigation. */
  readonly drill: OutputEmitterRef<TmReportDrillEvent> = output<TmReportDrillEvent>();

  /** Emits each result as it lands. */
  readonly ran: OutputEmitterRef<TmReportResult> = output<TmReportResult>();

  // ---------------------------------------------------------------------------
  // Services
  // ---------------------------------------------------------------------------

  readonly #api = inject(TmApi);
  readonly #l10n = inject(TmL10n);
  readonly #localization = inject(TmLocalization);
  readonly #entities = inject(TmEntities);
  readonly #telemetry = inject(TmTelemetry);
  readonly #format = inject(ɵTmReportFormat);
  readonly #presenter = inject(TmErrorPresenter);
  readonly #injector = inject(EnvironmentInjector);
  readonly #now = inject(TM_NOW);
  readonly #declarations = inject(TM_APP_DECLARATIONS, { optional: true });
  readonly #details = inject(ɵTM_DETAILS_CONTEXT, { optional: true });
  readonly #destroyRef = inject(DestroyRef);

  /** The grid id of an unnamed inline report: one per instance, so its widths are not remembered. */
  readonly #instance = `inline-${++unnamed}`;

  /**
   * Which report the host shows, which the state another report drops is
   * keyed by: a stored report by its id, a coded one by its key, a named
   * inline one by its name, and an unnamed inline one by this host. A new
   * document of the same report therefore runs again, keeping the bar's
   * values, the held result and the expansion.
   */
  readonly #identity: Signal<string> = computed(() => {
    const report = this.report();
    if ('id' in report) {
      return `id:${report.id}`;
    }
    if ('key' in report) {
      return `key:${report.key}`;
    }
    return report.name !== undefined ? `inline:${report.name}` : this.#instance;
  });

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  /**
   * The report as a run sends it: it changes when another report is named or
   * an inline report's document changes, not when the same stored or coded
   * report is named anew.
   */
  readonly #report = computed(() => this.report(), { equal: sameReport });

  /**
   * What a run depends on besides the generation: the report with its
   * document, and the bound arguments. A change resets the page, the trigger
   * and the shown failure.
   */
  readonly #scope = computed(() => ({ report: this.#report(), bound: this.parameters() }));

  /** The supplied arguments: the bar's commits, dropped when another report is named. */
  readonly #args = linkedSignal<string, TmReportArgs>({ source: this.#identity, computation: () => ({}) });

  /** The generation, bumped by each `run()`. */
  readonly #generation = signal(0);

  /**
   * Whether runs may start: from the first, unless a held result shows
   * first, which holds for another report too. A change of the bound
   * arguments or of an inline report's document over the same report runs,
   * held result or not.
   */
  readonly #armed = linkedSignal<{ readonly identity: string; readonly scope: unknown }, boolean>({
    source: () => ({ identity: this.#identity(), scope: this.#scope() }),
    computation: (source, previous) =>
      previous === undefined || previous.source.identity !== source.identity ? untracked(this.held) === undefined : true,
  });

  /** The page asked for: from the first row, at the kind's page size until the pager sets one. */
  readonly #paging = linkedSignal<unknown, { readonly skip: number; readonly take: number | undefined }>({
    source: this.#scope,
    computation: () => ({ skip: 0, take: undefined }),
  });

  /** How the latest trigger wants its run to look and travel; an argument change is a foreground run. */
  readonly #trigger = linkedSignal<unknown, TmTrigger>({
    source: this.#scope,
    computation: () => ({ quiet: false, background: false, name: 'open' }),
  });

  /** Whether the user stopped the run, which holds until the next trigger. */
  readonly #cancelled = linkedSignal<unknown, boolean>({ source: this.#scope, computation: () => false });

  /** The held result: the `held` input until the first run lands, and again when another report is named. */
  readonly #held = linkedSignal<{ readonly identity: string; readonly held: TmReportResult | undefined }, TmReportResult | undefined>({
    source: () => ({ identity: this.#identity(), held: this.held() }),
    computation: (source) => source.held,
  });

  /** The page the held result shows, beside the result it belongs to; `null` before a run lands. */
  readonly #shown = signal<{ readonly result: TmReportResult; readonly page: TmPage | undefined } | null>(null);

  /**
   * What the last failed run means, while it shows; dropped when another
   * report is named and when the bound arguments or the document change, as
   * the run that may resolve it starts.
   */
  readonly #problem = linkedSignal<unknown, ɵTmReportProblem | null>({ source: this.#scope, computation: () => null });

  /** The last failure; dropped when another report is named. */
  readonly #error = linkedSignal<string, TmApiError | null>({ source: this.#identity, computation: () => null });

  /** Whether a silent refresh failed and the held result stays; dropped when another report is named. */
  readonly #stale = linkedSignal<string, boolean>({ source: this.#identity, computation: () => false });

  /** The current run's abort signal. */
  readonly #abort = signal<AbortSignal>(new AbortController().signal);

  /** The run in flight, for its timing. */
  #started: TmRunStart | null = null;

  /** The notice strip's text; `null` hides the strip, as does naming another report. */
  protected readonly notice = linkedSignal<string, string | null>({ source: this.#identity, computation: () => null });

  /** Whether a foreground run has gone on for two seconds. */
  protected readonly slow = signal(false);

  // ---------------------------------------------------------------------------
  // The report's facts
  // ---------------------------------------------------------------------------

  /** The coded report a `{ key }` names, with its patches. */
  readonly #coded: Signal<TmCodedEntry | undefined> = computed(() => {
    const report = this.#report();
    return 'key' in report ? this.#declarations?.reports.find((entry) => entry.key === report.key) : undefined;
  });

  /** Whether the parameter bar shows. */
  readonly #showsBar = computed(() => this.showParameters() ?? (this.mode() === 'page' || this.mode() === 'assistant'));

  /** The stored report the host reads itself: once, beside the run, when it shows the bar without declarations. */
  readonly #stored = resource({
    params: () => {
      const report = this.#report();
      return 'id' in report && this.mode() !== 'widget' && this.#showsBar() && this.declarations() === undefined ? { id: report.id } : undefined;
    },
    loader: ({ params, abortSignal }) =>
      this.#api.read<{ readonly entities: readonly TmJsonObject[] }>('reports/get', { id: params.id }, { signal: abortSignal }).then((result) => {
        const definition = result.entities[0]?.['definitionJson'];
        const document = typeof definition === 'string' ? (JSON.parse(definition) as TmReportDocument) : (definition as unknown as TmReportDocument | undefined);
        const kind = result.entities[0]?.['kind'];
        return { document, kind: typeof kind === 'string' ? (kind as TmReportKind) : undefined };
      }),
  });

  /** The document the host knows: the inline report's, the page's, or the one it read. */
  readonly #documentKnown: Signal<TmReportDocument | undefined> = computed(() => {
    const report = this.#report();
    return 'inline' in report ? report.inline.document : (this.document() ?? (this.#stored.hasValue() ? this.#stored.value().document : undefined));
  });

  /** The kind before a result says: the held result's, the inline report's, the coded report's, or the document's. */
  readonly #kind: Signal<TmReportKind | undefined> = computed(() => {
    const report = this.#report();
    return (
      this.#held()?.kind ??
      ('inline' in report ? report.inline.kind : undefined) ??
      this.#coded()?.kind ??
      kindOfDocument(this.#documentKnown()) ??
      (this.#stored.hasValue() ? this.#stored.value().kind : undefined)
    );
  });

  /** The parameters the host knows: the page's, the coded report's, or the document's. */
  readonly #parameterList: Signal<readonly TmReportParameter[]> = computed(
    () => this.declarations() ?? this.#coded()?.parameters ?? this.#documentKnown()?.parameters ?? [],
  );

  /**
   * The arguments a run sends: the supplied ones, under the bound ones. Keys
   * match ignoring case, as the server matches them, and take a known
   * parameter's spelling, so a bound value replaces a supplied one however
   * either is spelled.
   */
  readonly #sent: Signal<TmReportArgs> = computed(() => {
    const spelling = new Map(this.#parameterList().map((parameter) => [parameter.key.toLowerCase(), parameter.key]));
    const sent: Record<string, TmJson> = {};
    // The key each lower-cased key was last sent under, so a later source replaces it.
    const sentAs = new Map<string, string>();
    for (const source of [this.#args(), this.parameters() ?? {}]) {
      for (const [key, value] of Object.entries(source)) {
        const lower = key.toLowerCase();
        const previous = sentAs.get(lower);
        if (previous !== undefined) {
          delete sent[previous];
        }
        const name = spelling.get(lower) ?? key;
        sent[name] = value;
        sentAs.set(lower, name);
      }
    }
    return sent;
  });

  /** The required parameters with neither a value nor a default; the sent keys carry the parameters' spelling. */
  readonly #missing: Signal<readonly TmReportParameter[]> = computed(() =>
    this.#parameterList().filter((parameter) => parameter.required === true && !defaulted(parameter) && blank(this.#sent()[parameter.key])),
  );

  /** In a card on a details page in create mode, a bound `null` waits for the record's id. */
  readonly #notSaved = computed(
    () =>
      this.mode() === 'card' &&
      this.#details?.mode() === 'create' &&
      Object.values(this.parameters() ?? {}).some((value) => value === null),
  );

  /** A coded report whose own component fetches its data: the host runs nothing. */
  readonly #selfFetching = computed(() => {
    const coded = this.#coded();
    return coded !== undefined && coded.route === undefined && coded.run === undefined && coded.component !== undefined;
  });

  /** The run the resource is keyed by; `undefined` holds the host still. */
  readonly #request = computed<TmRunRequest | undefined>(
    () => {
      if (!this.#armed() || this.#cancelled() || this.#notSaved() || this.#missing().length > 0 || this.#selfFetching()) {
        return undefined;
      }
      const paging = this.#paging();
      return {
        report: this.#report(),
        args: this.#sent(),
        generation: this.#generation(),
        skip: paging.skip,
        take: paging.take,
        background: this.#trigger().background,
      };
    },
    {
      equal: (a, b) =>
        a === b ||
        (a !== undefined &&
          b !== undefined &&
          a.report === b.report &&
          a.generation === b.generation &&
          a.skip === b.skip &&
          a.take === b.take &&
          a.background === b.background &&
          JSON.stringify(a.args) === JSON.stringify(b.args)),
    },
  );

  /** The run: one resource, keyed by the request. */
  readonly #run = resource({
    params: () => this.#request(),
    loader: async ({ params, abortSignal }) => {
      this.#abort.set(abortSignal);
      this.#started = { request: params, at: performance.now(), trigger: untracked(this.#trigger).name };
      // The page is fixed as the run starts, so the footer pages by what was asked.
      const page = this.#pageOf(params);
      try {
        const result = await this.#fetch(params, page, abortSignal);
        if (!abortSignal.aborted) {
          this.#settle(result, page);
        }
        return result;
      } catch (error) {
        if (!abortSignal.aborted) {
          this.#fail(error, params);
        }
        throw error;
      }
    },
  });

  /** A coded report's own component, loaded once. */
  readonly #component = resource({
    params: () => this.#coded()?.component,
    loader: ({ params }) => params().then((loaded) => ('default' in loaded ? loaded.default : loaded)),
  });

  /**
   * What a self-fetching component's fetch is keyed by: the generation and
   * the arguments sent; `null` for any other report.
   */
  readonly #selfKey: Signal<string | null> = computed(() =>
    this.#selfFetching() ? `${this.#generation()} ${JSON.stringify(this.#sent())}` : null,
  );

  /** A self-fetching component's abort controller: a new one per generation and arguments. */
  readonly #selfAbort: Signal<AbortController | null> = computed(() => (this.#selfKey() === null ? null : new AbortController()));

  // ---------------------------------------------------------------------------
  // Public state
  // ---------------------------------------------------------------------------

  /** Whether the host waits for an argument, runs, failed, or shows its result. */
  readonly status: Signal<'waiting' | 'loading' | 'ready' | 'error'> = computed(() => {
    if (this.#notSaved() || this.#missing().length > 0 || this.#problem()?.kind === 'waiting') {
      return 'waiting';
    }
    if (this.#run.isLoading()) {
      return 'loading';
    }
    return this.#problem() !== null ? 'error' : 'ready';
  });

  /** The supplied arguments. */
  readonly args: Signal<TmReportArgs> = this.#args.asReadonly();

  /** The held result, with a studio's presentation edits laid over it. */
  readonly result: Signal<TmReportResult | undefined> = computed(() => {
    const result = this.#held();
    const overlay = this.overlay();
    if (result === undefined || overlay === undefined) {
      return result;
    }
    return { ...result, columns: result.columns.map((column, index) => ({ ...column, ...overlay.terms[index] }) as TmReportColumn) };
  });

  /** The last failure; `null` after a success. */
  readonly error: Signal<TmApiError | null> = this.#error.asReadonly();

  /** When the shown result was computed; `null` before one. */
  readonly executedAt: Signal<string | null> = computed(() => this.#held()?.executedAt ?? null);

  /** Whether a silent refresh failed and the shown result is older than asked. */
  readonly stale: Signal<boolean> = this.#stale.asReadonly();

  /** The generation, bumped by each `run()`. */
  readonly generation: Signal<number> = this.#generation.asReadonly();

  /**
   * The current run's abort signal, for a coded component that fetches its
   * own data: it aborts on `run()`, on an argument change and on leaving.
   */
  readonly signal: Signal<AbortSignal> = computed(() => this.#selfAbort()?.signal ?? this.#abort());

  /**
   * Whether the current run is a background one: a silent host's refresh,
   * such as a dashboard tile's scheduled one, unless `run()` says otherwise,
   * or a `run({ background: true })`. A coded component that fetches its own
   * data passes it to `TmApi.read`, so the refresh renews no session.
   */
  readonly background: Signal<boolean> = computed(() => this.#trigger().background);

  // ---------------------------------------------------------------------------
  // The view
  // ---------------------------------------------------------------------------

  /** The skeleton table's rows. */
  protected readonly skeletonRows = SKELETON_ROWS;

  /** The skeleton's shape: a table, unless the report is known to be a pivot or a chart. */
  protected readonly skeletonShape: Signal<'table' | 'block'> = computed(() => {
    const kind = this.#kind();
    return kind === 'Pivot' || kind === 'Chart' ? 'block' : 'table';
  });

  /** What the output shows. */
  protected readonly view: Signal<TmHostView> = computed<TmHostView>(() => {
    // --- Waiting for the record, or for a required argument ---
    if (this.#notSaved()) {
      return this.#state('not-saved', 'file-plus', this.#text('notSaved'), '', null);
    }
    const missing = this.#missing();
    const problem = this.#problem();
    if (missing.length > 0 || problem?.kind === 'waiting') {
      return this.#waiting(missing.length > 0 ? missing.map((parameter) => this.#format.parameterLabel(parameter)) : this.#labelsOf(problem));
    }

    // --- A self-fetching coded report: its own component is the whole output ---
    const component = this.#component.hasValue() ? this.#component.value() : undefined;
    const replaced = this.#coded()?.component !== undefined;
    if (this.#selfFetching()) {
      return component === undefined ? { kind: 'skeleton', shape: this.skeletonShape() } : { kind: 'component', component };
    }

    // --- A pending run: the skeleton, or the held output, reloading unless the trigger is quiet ---
    const held = this.result();
    const output = (reloading: boolean): TmHostView =>
      held === undefined || (replaced && component === undefined)
        ? { kind: 'skeleton', shape: this.skeletonShape() }
        : { kind: 'output', result: held, reloading, empty: isEmpty(held), component: component ?? null };
    if (this.#run.isLoading()) {
      return output(!this.#trigger().quiet);
    }

    // --- A failure's state; else the held output, a coded component in place of the renderer ---
    if (problem !== null) {
      return this.#problemView(problem);
    }
    return output(false);
  });

  /** The output view, when it shows. */
  protected readonly output = computed(() => {
    const view = this.view();
    return view.kind === 'output' ? view : null;
  });

  /** The state view, when it shows. */
  protected readonly stateView = computed(() => {
    const view = this.view();
    return view.kind === 'state' ? view : null;
  });

  /** The coded component, when it shows: a self-fetching one in place of the output, else in place of the renderer. */
  protected readonly componentView = computed(() => {
    const view = this.view();
    return view.kind === 'component' || view.kind === 'output' ? view.component : null;
  });

  /** The error state's view, when it shows. */
  protected readonly errorView = computed(() => {
    const view = this.view();
    return view.kind === 'error' ? view.view : null;
  });

  /** Whether a run is in flight, for `aria-busy`. */
  protected readonly busy: Signal<'true' | null> = computed(() => (this.#run.isLoading() ? 'true' : null));

  /** Whether the shown page holds every row, so a summary's totals may show. */
  protected readonly whole: Signal<boolean> = computed(() => {
    const table = this.result()?.table;
    return table !== undefined && !table.totalsOmitted;
  });

  /** The grid's id: the report's id, key or name, then the scope. */
  protected readonly gridId: Signal<string> = computed(() => {
    const report = this.#report();
    const name = 'id' in report ? String(report.id) : 'key' in report ? report.key : (report.name ?? this.#instance);
    const scope = this.stateScope();
    return `report.${name}${scope === undefined ? '' : `.${scope}`}`;
  });

  /** The footer, by mode: none in a widget. */
  protected readonly footer: Signal<TmFooter | null> = computed(() => {
    const mode = this.mode();
    const result = this.result();
    if (mode === 'widget' || result === undefined) {
      return null;
    }
    const time = this.#time(result.executedAt);
    const table = result.table;
    const tabular = (result.kind === 'List' || result.kind === 'Summary') && table !== undefined;
    const stale = this.#stale();
    const trace = this.#error()?.traceId;
    return {
      rows: mode === 'page' && tabular ? this.#rowsText(result) : null,
      at: result.executedAt,
      updated: this.#text('footer.updated', { time }),
      stale: stale ? this.#text('footer.stale', { time }) : null,
      reference: stale && trace !== undefined && trace !== '' ? `${this.#referenceText()} ${trace}` : null,
      totalsOmitted: tabular && table.totalsOmitted ? this.#text('footer.totalsOmitted') : null,
      pager: mode === 'page' && tabular ? this.#pager(result) : null,
    };
  });

  /** Whether the footer's box shows: in every mode but a widget, held result or not, so the output's box never changes height. */
  protected readonly hasFooter: Signal<boolean> = computed(() => this.mode() !== 'widget');

  /** "Loading the report". */
  protected readonly loadingText = this.#localization.ɵtext('tm.report.loading');
  /** The reloading bar's name. */
  protected readonly reloadingText = this.#localization.ɵtext('tm.report.reloading');
  /** "No data for these parameters". */
  protected readonly noDataText = this.#localization.ɵtext('tm.report.noData');
  /** "Still running…". */
  protected readonly stillRunningText = this.#localization.ɵtext('tm.report.stillRunning');
  /** "Cancel". */
  protected readonly cancelText = this.#localization.ɵtext('tm.report.cancel');
  /** "Run again". */
  protected readonly runAgainText = this.#localization.ɵtext('tm.report.cancelled.runAgain');
  /** The notice's Dismiss. */
  protected readonly dismissText = this.#localization.ɵtext('tm.report.dismiss');

  /** "Reference", which names the stale marker's trace id. */
  readonly #referenceText = inject(TM_UI_TRANSLATE)('reference.label');

  /**
   * Registers the strings and glyphs, shows Cancel once a foreground run
   * goes on for two seconds, aborts a self-fetching component's fetch when
   * it is superseded or the host leaves, and drops a pivot's expansion when
   * another report is named.
   */
  constructor() {
    tmPrepareReports();
    void this.#entities.load().catch(() => undefined);

    // --- A self-fetching component's fetch: the previous one aborts on a new key and on leaving ---
    effect((onCleanup) => {
      const controller = this.#selfAbort();
      if (controller !== null) {
        onCleanup(() => controller.abort());
      }
    });

    // --- Another report: the previous one's expanded members mean nothing ---
    let named: string | undefined;
    effect(() => {
      const identity = this.#identity();
      if (named !== undefined && named !== identity) {
        untracked(() => this.expansion.set(undefined));
      }
      named = identity;
    });

    // --- Cancel after 2 s of a run the user sees ---
    effect((onCleanup) => {
      const visible = this.#run.isLoading() && !(this.#trigger().quiet && this.#held() !== undefined);
      this.slow.set(false);
      if (visible) {
        const timer = setTimeout(() => this.slow.set(true), SLOW_MS);
        onCleanup(() => clearTimeout(timer));
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Methods
  // ---------------------------------------------------------------------------

  /**
   * Commits arguments, as the parameter bar does: a new run from the first page.
   *
   * @param patch - The values to set; `null` omits a parameter.
   */
  setArgs(patch: TmReportArgs): void {
    this.#args.update((args) => ({ ...args, ...patch }));
    this.#paging.set({ skip: 0, take: undefined });
    this.#trigger.set({ quiet: false, background: false, name: 'arguments' });
    this.#cancelled.set(false);
    this.#problem.set(null);
    this.#armed.set(true);
  }

  /**
   * Runs the report again, as a new generation. A silent host keeps its
   * output unchanged until the run lands, and sends it as a background run
   * unless told otherwise.
   *
   * @param options - `clear` drops the held result first; `background` overrides whether the run is a background one.
   */
  run(options: { readonly clear?: boolean; readonly background?: boolean } = {}): void {
    const silent = this.refresh() === 'silent';
    // A refresh asks for the page on screen, so a first run's page size holds
    // until an argument changes.
    const page = this.#shownPage();
    if (page !== undefined) {
      this.#paging.set(page);
    }
    if (options.clear === true) {
      this.#held.set(undefined);
      this.#stale.set(false);
    }
    this.#trigger.set({
      quiet: silent,
      background: silent ? options.background !== false : options.background === true,
      name: silent ? 'silent' : 'refresh',
    });
    this.#cancelled.set(false);
    this.#problem.set(null);
    this.#armed.set(true);
    this.#generation.update((generation) => generation + 1);
  }

  /**
   * Stops the run in flight. With nothing held, the output says the report
   * was stopped; over a held result it is silent, and the pager returns to
   * the page the held result shows.
   */
  cancel(): void {
    if (!this.#run.isLoading()) {
      return;
    }
    this.#record('cancelled', untracked(this.#kind));
    // The request goes idle until run(); setting the resource aborts the
    // load in flight, which a request going idle alone leaves running.
    this.#cancelled.set(true);
    this.#run.set(undefined);
    const page = this.#shownPage();
    this.#paging.set(page === undefined ? { skip: 0, take: undefined } : page);
    if (this.#held() === undefined) {
      const error = new TmApiError({ kind: 'cancelled' });
      this.#error.set(error);
      this.#problem.set({ kind: 'cancelled' });
    }
  }

  /**
   * Downloads the shown result as an Excel workbook, with the shown result's
   * effective arguments, at the normal priority in every mode.
   *
   * @returns A promise that settles once the file is saved or the failure presented.
   */
  async export(): Promise<void> {
    const report = this.#report();
    if ('key' in report && this.#coded()?.export === 'None') {
      return;
    }
    const body = {
      ...('id' in report ? { id: report.id } : 'key' in report ? { key: report.key } : { inline: this.#inlineBody(report) }),
      arguments: this.#shownArgs(),
      ...(this.dashboardId() !== undefined && { dashboardId: this.dashboardId() }),
    };
    // Leaving aborts the download.
    const abort = new AbortController();
    const unregister = this.#destroyRef.onDestroy(() => abort.abort());
    try {
      const file = await this.#api.download('reports/export', body, { signal: abort.signal });
      const document = this.#injector.get(DOCUMENT);
      const url = URL.createObjectURL(file.blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.fileName;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
      // Some browsers read the URL after the click returns, so it lives a while.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      if (error instanceof TmApiError && error.kind !== 'cancelled') {
        await this.#presenter.present(error, { kind: 'action', entity: this.result()?.root });
      }
    } finally {
      unregister();
    }
  }

  /**
   * Expands every pivot member that has children.
   *
   * @param axis - One axis; both when absent.
   */
  expandAll(axis?: 'rows' | 'columns'): void {
    const cube = this.result()?.cube;
    if (cube === undefined) {
      return;
    }
    const parents = (members: readonly { readonly parent?: number }[]): number[] => [
      ...new Set(members.map((member) => member.parent).filter((parent): parent is number => parent !== undefined)),
    ];
    const current = this.expansion() ?? { rows: [], columns: [] };
    this.expansion.set({
      rows: axis === 'columns' ? current.rows : parents(cube.rowMembers),
      columns: axis === 'rows' ? current.columns : parents(cube.columnMembers),
    });
  }

  /**
   * Collapses every pivot member.
   *
   * @param axis - One axis; both when absent.
   */
  collapseAll(axis?: 'rows' | 'columns'): void {
    const current = this.expansion() ?? { rows: [], columns: [] };
    this.expansion.set({ rows: axis === 'columns' ? current.rows : [], columns: axis === 'rows' ? current.columns : [] });
  }

  /**
   * Shows a notice in the strip over the output's top edge, such as a
   * refused drill-through. Internal: the renderers and the studio write it.
   *
   * @param text - The notice; `null` hides the strip.
   */
  ɵnotify(text: string | null): void {
    this.notice.set(text);
  }

  /**
   * Shows a page of a paged list or summary; paging pushes no history.
   *
   * @param page - The page, from 1.
   */
  protected goTo(page: number): void {
    // The pager pages by the size of the page it shows.
    const size = this.#shownPage()?.take ?? pageSize(this.result()?.kind) ?? SUMMARY_TAKE;
    this.#paging.set({ skip: Math.max(0, page - 1) * size, take: size });
    this.#trigger.set({ quiet: false, background: false, name: 'arguments' });
    this.#cancelled.set(false);
    this.#problem.set(null);
    this.#armed.set(true);
  }

  // ---------------------------------------------------------------------------
  // The run
  // ---------------------------------------------------------------------------

  /**
   * Calls the report's transport: `reports/run` for a stored or inline
   * report, a coded report's route or its own `run`.
   *
   * @param request - The run.
   * @param page - The page it asks for; `undefined` for a coded report and a pivot or a chart.
   * @param signal - The run's abort signal.
   * @returns The result.
   */
  #fetch(request: TmRunRequest, page: TmPage | undefined, signal: AbortSignal): Promise<TmReportResult> {
    const report = request.report;
    const low = this.mode() === 'widget';
    const options: TmReadOptions = { signal, ...(request.background && { background: true }), ...(low && { priority: 'low' as const }) };

    // --- A coded report: its own run, or its route with the arguments in camelCase ---
    if ('key' in report) {
      const coded = this.#coded();
      if (coded?.run !== undefined) {
        return coded.run(this.#api, request.args, options);
      }
      if (coded?.route === undefined) {
        return Promise.reject(new TmApiError({ kind: 'not-found', status: 404, message: `No coded report has the key '${report.key}'.` }));
      }
      const camel = Object.fromEntries(Object.entries(request.args).map(([key, value]) => [key.charAt(0).toLowerCase() + key.slice(1), value]));
      return this.#api.read<TmReportResult>(coded.route, camel, options);
    }

    // --- A stored or inline report: reports/run, paged for a list or a summary ---
    const dashboardId = untracked(this.dashboardId);
    const body = {
      ...('id' in report ? { id: report.id } : { inline: this.#inlineBody(report) }),
      arguments: request.args,
      ...(dashboardId !== undefined && { dashboardId }),
      ...(page !== undefined && { ...(page.skip > 0 && { skip: page.skip }), take: page.take, includeCount: true }),
    };
    return this.#api.read<TmReportResult>('reports/run', body, options);
  }

  /**
   * The page a run asks for: the pager's, else the kind's page size, which
   * is a summary's while the kind is unknown, so a stored report's first run
   * shows a summary's totals and a list's count.
   *
   * @param request - The run.
   * @returns The page; `undefined` for a coded report and for a pivot or a chart.
   */
  #pageOf(request: TmRunRequest): TmPage | undefined {
    if ('key' in request.report) {
      return undefined;
    }
    const take = request.take ?? pageSize(untracked(this.#kind));
    return take === undefined ? undefined : { skip: request.skip, take };
  }

  /**
   * The page the held result shows: the one its run asked for, else the
   * first at its kind's page size.
   *
   * @returns The page; `undefined` when nothing is held or the result does not page.
   */
  #shownPage(): TmPage | undefined {
    const result = this.#held();
    const shown = this.#shown();
    if (result === undefined) {
      return undefined;
    }
    if (shown !== null && shown.result === result) {
      return shown.page;
    }
    const take = pageSize(result.kind);
    return take === undefined ? undefined : { skip: 0, take };
  }

  /**
   * The shown result's effective arguments, as a run takes them: the
   * supplied values and the defaults as the run evaluated them, so an export
   * holds what the screen shows even while another run is pending or a
   * default such as today's date has moved on.
   *
   * @returns The arguments; the next run's while nothing is held.
   */
  #shownArgs(): TmReportArgs {
    const result = this.#held();
    if (result === undefined) {
      return this.#sent();
    }
    return Object.fromEntries(
      result.arguments
        .filter((argument) => argument.source !== 'Omitted' && argument.value !== undefined)
        .map((argument) => [argument.key, argument.value as TmJson]),
    );
  }

  /**
   * An inline report as `reports/run` takes it: its title is its own text,
   * else its key's text, else absent.
   *
   * @param report - The inline report.
   * @returns The body's `inline` member.
   */
  #inlineBody(report: Extract<TmReportRef, { readonly inline: unknown }>): TmJsonObject {
    const { root, kind, document, title, titleKey } = report.inline;
    const text = title ?? (titleKey === undefined ? undefined : untracked(this.#localization.ɵtext(titleKey)));
    return {
      root,
      kind,
      document: document as unknown as TmJsonObject,
      ...(report.name !== undefined && { name: report.name }),
      ...(text !== undefined && { title: text }),
    };
  }

  /**
   * Applies a result that landed.
   *
   * @param result - The result.
   * @param page - The page the run asked for.
   */
  #settle(result: TmReportResult, page: TmPage | undefined): void {
    this.#held.set(result);
    this.#shown.set({ result, page });
    this.#problem.set(null);
    this.#error.set(null);
    this.#stale.set(false);
    this.#record(isEmpty(result) ? 'empty' : 'ok', result.kind);
    this.ran.emit(result);
  }

  /**
   * Applies a failed run: `forbidden` and `not-found` clear the held result
   * in every mode; a silent host keeps its held result and marks it stale;
   * any other failure shows its state.
   *
   * @param thrown - What the run rejected with.
   * @param request - The run.
   */
  #fail(thrown: unknown, request: TmRunRequest): void {
    const error =
      thrown instanceof TmApiError ? thrown : new TmApiError({ kind: 'server', code: 'client-fault', message: thrown instanceof Error ? thrown.message : String(thrown) });
    const report = request.report;
    const named = 'inline' in report && report.name !== undefined;
    const problem = ɵtmReportProblem(error, named);
    this.#error.set(error);
    this.#record(problem.kind === 'waiting' ? 'waiting' : 'error', untracked(this.#kind));

    // A named inline report's document is a developer's: the failure is reported as a client error.
    if (problem.kind === 'needs-fixing' && problem.developer) {
      this.#telemetry.error(error, { report: (report as { readonly name: string }).name });
    }
    if (error.kind === 'forbidden' || error.kind === 'not-found') {
      this.#held.set(undefined);
      this.#stale.set(false);
      this.#problem.set(problem);
      return;
    }
    if (this.refresh() === 'silent' && this.#held() !== undefined && problem.kind !== 'waiting') {
      this.#stale.set(true);
      this.#problem.set(null);
      return;
    }
    this.#problem.set(problem);
  }

  /**
   * Records the run in flight's `tm.report.run` timing, once.
   *
   * @param outcome - How it ended.
   * @param kind - The report's kind, when known.
   */
  #record(outcome: 'ok' | 'empty' | 'waiting' | 'error' | 'cancelled', kind: TmReportKind | undefined): void {
    const started = this.#started;
    if (started === null) {
      return;
    }
    this.#started = null;
    const report = started.request.report;
    this.#telemetry.timing('tm.report.run', performance.now() - started.at, {
      kind: kind === undefined ? 'unknown' : kind.toLowerCase(),
      source: 'id' in report ? 'stored' : 'key' in report ? 'coded' : 'inline',
      mode: untracked(this.mode),
      trigger: started.trigger,
      outcome,
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  /**
   * A text of the entry point.
   *
   * @param key - The key under `tm.report`.
   * @param params - The message's arguments.
   * @returns The text.
   */
  #text(key: string, params?: Readonly<Record<string, unknown>>): string {
    return this.#localization.ɵtext(`tm.report.${key}`, params)();
  }

  /**
   * A report state.
   *
   * @param state - Which state.
   * @param icon - Its glyph.
   * @param heading - Its heading.
   * @param message - Its line; empty for none.
   * @param action - Its action.
   * @returns The view.
   */
  #state(
    state: Extract<TmHostView, { readonly kind: 'state' }>['state'],
    icon: string,
    heading: string,
    message: string,
    action: 'run-again' | null,
  ): TmHostView {
    return { kind: 'state', state, icon, heading, message, action };
  }

  /**
   * The waiting state, with the empty parameters' labels; in a widget, the first one's sentence.
   *
   * @param labels - The empty parameters' labels.
   * @returns The view.
   */
  #waiting(labels: readonly string[]): TmHostView {
    if (this.mode() === 'widget') {
      return this.#state('waiting', 'sliders-horizontal', this.#text('waiting.widget', { label: labels[0] ?? '' }), '', null);
    }
    const names = labels.length === 0 ? '' : this.#text('waiting.names', { names: labels.join(', ') });
    return this.#state('waiting', 'sliders-horizontal', this.#text('waiting.title'), names, null);
  }

  /**
   * The labels of the parameters a `422` names.
   *
   * @param problem - The waiting problem.
   * @returns The labels.
   */
  #labelsOf(problem: ɵTmReportProblem | null): readonly string[] {
    const keys = problem?.kind === 'waiting' ? problem.keys : [];
    const parameters = this.#parameterList();
    return keys.map((key) => {
      const parameter = parameters.find((candidate) => candidate.key.toLowerCase() === key.toLowerCase());
      return parameter === undefined ? key : this.#format.parameterLabel(parameter);
    });
  }

  /**
   * The view of a failure.
   *
   * @param problem - What it means.
   * @returns The view.
   */
  #problemView(problem: ɵTmReportProblem): TmHostView {
    switch (problem.kind) {
      case 'too-much':
        return this.#state('too-much', 'circle-alert', this.#text('tooMuch.title'), this.#text('tooMuch.hint'), null);
      case 'needs-fixing':
        return this.#state('needs-fixing', 'wrench', this.#text('needsFixing.title'), this.#text('needsFixing.hint'), null);
      case 'measure':
        return this.#state('measure', 'circle-alert', this.#text('measureFailed.title'), this.#reason(problem.failure), null);
      case 'cancelled':
        return this.#state('cancelled', 'circle-pause', this.#text('cancelled.title'), '', 'run-again');
      default: {
        const error = this.#error() ?? new TmApiError({ kind: 'server' });
        return { kind: 'error', view: this.#presenter.describe(error, { kind: 'read', entity: this.result()?.root }) };
      }
    }
  }

  /**
   * A failed calculation's reason: the measure, the cell, and the remedy.
   *
   * @param failure - The failure.
   * @returns The text; empty for a reason the client does not know.
   */
  #reason(failure: ɵTmReportMeasureFailure): string {
    if (failure.reason === 'other') {
      return '';
    }
    const measure = this.#measureLabel(failure.pointer);
    // Without a row, SQL raised the error: it names neither the term nor the group.
    if (failure.row === undefined) {
      return this.#text(failure.reason === 'divide-by-zero' ? 'measureFailed.divideByZeroRows' : 'measureFailed.overflowRows', { measure });
    }
    const captions = (list: readonly (string | null)[]): string =>
      list.length === 0 ? this.#text('total') : list.map((caption) => caption ?? this.#text('none')).join(' × ');
    const cell = failure.column === undefined ? captions(failure.row) : `${captions(failure.row)} × ${captions(failure.column)}`;
    return this.#text(failure.reason === 'divide-by-zero' ? 'measureFailed.divideByZero' : 'measureFailed.overflow', { measure, cell });
  }

  /**
   * The label of the term a pointer names, from the document the host knows,
   * else from the held result's columns.
   *
   * @param pointer - The term's document pointer.
   * @returns The label; "A calculation" when nothing names it.
   */
  #measureLabel(pointer: string): string {
    const fallback = this.#text('measureFailed.calculation');
    if (pointer === '') {
      return fallback;
    }
    const root = this.#rootKnown();
    const document = this.#documentKnown();
    const term = document === undefined ? null : termAt(document, pointer);
    if (term !== null) {
      const column = { role: 'Measure', kind: 'Value', type: 'Numeric', ...term, expression: term.expr } as TmReportColumn;
      const label = this.#format.label(column, root);
      if (label !== '') {
        return label;
      }
    }
    const result = this.#held();
    const column = result === undefined ? undefined : columnAt(result, pointer);
    return column === undefined ? fallback : this.#format.label(column, result?.root) || fallback;
  }

  /**
   * The report's root entity, as far as the host knows it.
   *
   * @returns The root.
   */
  #rootKnown(): string | undefined {
    const report = this.#report();
    return this.#held()?.root ?? ('inline' in report ? report.inline.root : undefined);
  }

  /**
   * A run's time as the footer writes it: the time alone for a run today in
   * the display zone, else the date and the time.
   *
   * @param at - The instant.
   * @returns The text.
   */
  #time(at: string): string {
    const day = (instant: string): string => this.#l10n.formatDateTime(instant, { timeStyle: 'none', zoneLabel: 'none' });
    return day(at) === day(new Date(this.#now()).toISOString()) ? this.#l10n.formatTime(at) : this.#l10n.formatDateTime(at, { dateStyle: 'medium' });
  }

  /**
   * The footer's row range and count.
   *
   * @param result - A list or summary result.
   * @returns The text.
   */
  #rowsText(result: TmReportResult): string {
    const table = result.table!;
    const shown = table.rows.rows.length;
    const page = this.#shownPage();
    // A coded result is one page, shown whole: the count alone.
    if ('key' in this.#report() || table.count === undefined || page === undefined) {
      return this.#text('footer.count', { count: shown });
    }
    const first = shown === 0 ? 0 : page.skip + 1;
    const last = page.skip + shown;
    const count = this.#l10n.formatNumber(table.count);
    return this.#text(table.countCapped ? 'footer.rowsCapped' : 'footer.rows', {
      first: this.#l10n.formatNumber(first),
      last: this.#l10n.formatNumber(last),
      count,
    });
  }

  /**
   * The pager, past one page of a stored or inline report.
   *
   * @param result - A list or summary result.
   * @returns The pager's state; `null` on one page.
   */
  #pager(result: TmReportResult): TmFooter['pager'] {
    const table = result.table!;
    const page = this.#shownPage();
    if ('key' in this.#report() || table.count === undefined || page === undefined || (table.count <= page.take && page.skip === 0)) {
      return null;
    }
    // While a run to another page is in flight the pager shows that page; once it lands, fails or is
    // cancelled, the page the held result shows, which also moves the pager back after a cancel.
    const asked = this.#paging();
    const current: TmPage = this.#run.isLoading() && asked.take !== undefined ? { skip: asked.skip, take: asked.take } : page;
    return { page: Math.floor(current.skip / current.take) + 1, size: page.take, total: table.count, capped: table.countCapped };
  }
}

/**
 * Whether a result holds no data: an empty table, cube or series.
 *
 * @param result - The result.
 * @returns Whether it is empty.
 */
function isEmpty(result: TmReportResult): boolean {
  if (result.table !== undefined) {
    return result.table.rows.rows.length === 0;
  }
  if (result.cube !== undefined) {
    return result.cube.cells.length === 0;
  }
  return false;
}
