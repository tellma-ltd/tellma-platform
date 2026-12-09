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
import { TmL10n } from '@tellma/core-ui';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmButton } from '@tellma/core-ui/button';
import { TmEmptyState } from '@tellma/core-ui/empty-state';
import { TmIcon } from '@tellma/core-ui/icon';
import { TmPager } from '@tellma/core-ui/pager';
import { TmProgressBar } from '@tellma/core-ui/progress';
import { TmSkeleton } from '@tellma/core-ui/skeleton';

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
/** The rows a summary's page holds, so every summary with `top` fits on one page and can show its totals. */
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
  /** The page, from 0, for a list or a summary. */
  readonly page: number;
  /** Whether the run is a background one, which stamps no activity. */
  readonly background: boolean;
}

/** How the latest trigger wants its run to look and travel. */
interface TmTrigger {
  /** Whether the held output stays unchanged, with no indicator, until the run lands. */
  readonly quiet: boolean;
  /** Whether the run is a background one. */
  readonly background: boolean;
}

/** A coded report as the app's declarations hold it: the server's entry with the features' patches. */
type TmCodedEntry = TmCodedReportMetadata & TmCodedReportPatch;

/** What the output shows. */
type TmHostView =
  | { readonly kind: 'skeleton'; readonly shape: 'table' | 'block' }
  | { readonly kind: 'output'; readonly result: TmReportResult; readonly reloading: boolean; readonly empty: boolean }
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
  imports: [NgComponentOutlet, TmAlert, TmButton, TmEmptyState, TmErrorState, TmIcon, TmPager, TmProgressBar, TmSkeleton, ɵTmReportTable],
  changeDetection: ChangeDetectionStrategy.OnPush,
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
            } @else if (shown.result.kind === 'List' || shown.result.kind === 'Summary') {
              <tm-report-table [result]="shown.result" [gridId]="gridId()" [whole]="whole()" />
            }
          </div>
        }
        <!-- A coded report's own component, in place of the renderers -->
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

    <!-- The footer: the rows, the run's time with its stale marker, the totals note, and the pager -->
    @if (footer(); as foot) {
      <div class="tm-report-host__footer">
        @if (foot.rows) {
          <span class="tm-report-host__rows">{{ foot.rows }}</span>
        }
        <span class="tm-report-host__updated">
          <time [attr.datetime]="foot.at">{{ foot.updated }}</time>
          @if (foot.stale) {
            <tm-icon class="tm-report-host__stale" name="circle-alert" [label]="foot.stale" />
          }
        </span>
        @if (foot.totalsOmitted) {
          <span class="tm-report-host__totals">{{ foot.totalsOmitted }}</span>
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

    .tm-report-host__footer {
      display: flex;
      flex: none;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-2);
      padding-block: var(--space-1);
      color: var(--text-muted);
      font-size: var(--font-size-sm);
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

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  /** What a run depends on besides the generation: the report and the bound arguments. A change resets the page and the trigger. */
  readonly #scope = computed(() => ({ report: this.report(), bound: this.parameters() }));

  /** The supplied arguments: the bar's commits. */
  readonly #args = signal<TmReportArgs>({});

  /** The generation, bumped by each `run()`. */
  readonly #generation = signal(0);

  /** Whether runs may start: from the first, unless a held result shows first. */
  readonly #armed = linkedSignal<unknown, boolean>({
    source: this.#scope,
    computation: (_, previous) => (previous === undefined ? untracked(this.held) === undefined : true),
  });

  /** The page, from 0. */
  readonly #page = linkedSignal<unknown, number>({ source: this.#scope, computation: () => 0 });

  /** How the latest trigger wants its run to look and travel; an argument change is a foreground run. */
  readonly #trigger = linkedSignal<unknown, TmTrigger>({ source: this.#scope, computation: () => ({ quiet: false, background: false }) });

  /** Whether the user stopped the run, which holds until the next trigger. */
  readonly #cancelled = linkedSignal<unknown, boolean>({ source: this.#scope, computation: () => false });

  /** The held result: the `held` input until the first run lands. */
  readonly #held = linkedSignal<TmReportResult | undefined>(() => this.held());

  /** What the last failed run means, while it shows. */
  readonly #problem = signal<ɵTmReportProblem | null>(null);

  /** The last failure. */
  readonly #error = signal<TmApiError | null>(null);

  /** Whether a silent refresh failed and the held result stays. */
  readonly #stale = signal(false);

  /** The current run's abort signal. */
  readonly #abort = signal<AbortSignal>(new AbortController().signal);

  /** The notice strip's text; `null` hides the strip. */
  protected readonly notice = signal<string | null>(null);

  /** Whether a foreground run has gone on for two seconds. */
  protected readonly slow = signal(false);

  // ---------------------------------------------------------------------------
  // The report's facts
  // ---------------------------------------------------------------------------

  /** The coded report a `{ key }` names, with its patches. */
  readonly #coded: Signal<TmCodedEntry | undefined> = computed(() => {
    const report = this.report();
    return 'key' in report ? this.#declarations?.reports.find((entry) => entry.key === report.key) : undefined;
  });

  /** Whether the parameter bar shows. */
  readonly #showsBar = computed(() => this.showParameters() ?? (this.mode() === 'page' || this.mode() === 'assistant'));

  /** The stored report the host reads itself: once, beside the run, when it shows the bar without declarations. */
  readonly #stored = resource({
    params: () => {
      const report = this.report();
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
    const report = this.report();
    return 'inline' in report ? report.inline.document : (this.document() ?? (this.#stored.hasValue() ? this.#stored.value().document : undefined));
  });

  /** The kind before a result says: the held result's, the inline report's, the coded report's, or the document's. */
  readonly #kind: Signal<TmReportKind | undefined> = computed(() => {
    const report = this.report();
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

  /** The arguments a run sends: the supplied ones, under the bound ones. */
  readonly #sent: Signal<TmReportArgs> = computed(() => ({ ...this.#args(), ...this.parameters() }));

  /** The required parameters with neither a value nor a default. */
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
      return {
        report: this.report(),
        args: this.#sent(),
        generation: this.#generation(),
        page: this.#page(),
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
          a.page === b.page &&
          a.background === b.background &&
          JSON.stringify(a.args) === JSON.stringify(b.args)),
    },
  );

  /** The run: one resource, keyed by the request. */
  readonly #run = resource({
    params: () => this.#request(),
    loader: async ({ params, abortSignal }) => {
      this.#abort.set(abortSignal);
      try {
        const result = await this.#fetch(params, abortSignal);
        if (!abortSignal.aborted) {
          this.#settle(result);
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

  /** The current run's abort signal, for a coded component that fetches its own data. */
  readonly signal: Signal<AbortSignal> = this.#abort.asReadonly();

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

    // --- A coded report's own component replaces the renderers ---
    const component = this.#component.hasValue() ? this.#component.value() : undefined;
    if (this.#coded()?.component !== undefined) {
      return component === undefined ? { kind: 'skeleton', shape: this.skeletonShape() } : { kind: 'component', component };
    }

    // --- A pending run: the skeleton, or the held output, reloading unless the trigger is quiet ---
    const held = this.result();
    if (this.#run.isLoading()) {
      return held === undefined
        ? { kind: 'skeleton', shape: this.skeletonShape() }
        : { kind: 'output', result: held, reloading: !this.#trigger().quiet, empty: isEmpty(held) };
    }

    // --- A failure's state ---
    if (problem !== null) {
      return this.#problemView(problem);
    }
    return held === undefined ? { kind: 'skeleton', shape: this.skeletonShape() } : { kind: 'output', result: held, reloading: false, empty: isEmpty(held) };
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

  /** The coded component, when it shows. */
  protected readonly componentView = computed(() => {
    const view = this.view();
    return view.kind === 'component' ? view.component : null;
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
    const report = this.report();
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
    return {
      rows: mode === 'page' && tabular ? this.#rowsText(result) : null,
      at: result.executedAt,
      updated: this.#text('footer.updated', { time }),
      stale: this.#stale() ? this.#text('footer.stale', { time }) : null,
      totalsOmitted: tabular && table.totalsOmitted ? this.#text('footer.totalsOmitted') : null,
      pager: mode === 'page' && tabular ? this.#pager(result) : null,
    };
  });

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

  /** Registers the strings and glyphs, and shows Cancel once a foreground run goes on for two seconds. */
  constructor() {
    tmPrepareReports();
    void this.#entities.load().catch(() => undefined);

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
    this.#page.set(0);
    this.#trigger.set({ quiet: false, background: false });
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
    if (options.clear === true) {
      this.#held.set(undefined);
      this.#stale.set(false);
    }
    this.#trigger.set({ quiet: silent, background: silent ? options.background !== false : options.background === true });
    this.#cancelled.set(false);
    this.#problem.set(null);
    this.#armed.set(true);
    this.#generation.update((generation) => generation + 1);
  }

  /** Stops the run in flight. With nothing held, the output says the report was stopped; over a held result it is silent. */
  cancel(): void {
    if (!this.#run.isLoading()) {
      return;
    }
    // The request goes idle until run(); setting the resource aborts the
    // load in flight, which a request going idle alone leaves running.
    this.#cancelled.set(true);
    this.#run.set(undefined);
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
    const report = this.report();
    if ('key' in report && this.#coded()?.export === 'None') {
      return;
    }
    const body = {
      ...('id' in report ? { id: report.id } : 'key' in report ? { key: report.key } : { inline: this.#inlineBody(report) }),
      arguments: this.#sent(),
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
    this.#page.set(Math.max(0, page - 1));
    this.#trigger.set({ quiet: false, background: false });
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
   * @param signal - The run's abort signal.
   * @returns The result.
   */
  #fetch(request: TmRunRequest, signal: AbortSignal): Promise<TmReportResult> {
    const report = request.report;
    const low = this.mode() === 'widget';
    const options: TmReadOptions = { signal, ...(request.background && { background: true }), ...(low && { priority: 'low' as const }) };

    // --- A coded report: its own run, or its route with the arguments in camelCase ---
    if ('key' in report) {
      const coded = this.#coded();
      if (coded?.run !== undefined) {
        return coded.run(this.#api, request.args, { signal, ...(low && { priority: 'low' as const }) });
      }
      if (coded?.route === undefined) {
        return Promise.reject(new TmApiError({ kind: 'not-found', status: 404, message: `No coded report has the key '${report.key}'.` }));
      }
      const camel = Object.fromEntries(Object.entries(request.args).map(([key, value]) => [key.charAt(0).toLowerCase() + key.slice(1), value]));
      return this.#api.read<TmReportResult>(coded.route, camel, options);
    }

    // --- A stored or inline report: reports/run, paged for a list or a summary ---
    const kind = untracked(this.#kind);
    const take = kind === 'List' ? LIST_TAKE : kind === 'Summary' ? SUMMARY_TAKE : undefined;
    const dashboardId = untracked(this.dashboardId);
    const body = {
      ...('id' in report ? { id: report.id } : { inline: this.#inlineBody(report) }),
      arguments: request.args,
      ...(dashboardId !== undefined && { dashboardId }),
      ...(take !== undefined && { skip: request.page * take, take, includeCount: true }),
    };
    return this.#api.read<TmReportResult>('reports/run', body, options);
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
   */
  #settle(result: TmReportResult): void {
    this.#held.set(result);
    this.#problem.set(null);
    this.#error.set(null);
    this.#stale.set(false);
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
    const report = this.report();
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
    const report = this.report();
    // A coded result is one page, shown whole: the count alone.
    if ('key' in report || table.count === undefined) {
      return this.#text('footer.count', { count: shown });
    }
    const take = result.kind === 'List' ? LIST_TAKE : SUMMARY_TAKE;
    const first = shown === 0 ? 0 : this.#page() * take + 1;
    const last = this.#page() * take + shown;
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
    const take = result.kind === 'List' ? LIST_TAKE : SUMMARY_TAKE;
    if ('key' in this.report() || table.count === undefined || (table.count <= take && this.#page() === 0)) {
      return null;
    }
    return { page: this.#page() + 1, size: take, total: table.count, capped: table.countCapped };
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
