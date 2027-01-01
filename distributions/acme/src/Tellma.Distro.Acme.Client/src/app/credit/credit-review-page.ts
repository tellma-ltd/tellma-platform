// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, Injector, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  type TmActionResult,
  TmApi,
  TmApiError,
  type TmContextError,
  type TmDecimal,
  TmDisplayName,
  type TmDisplayNameParts,
  TmDisplayNames,
  TmEntities,
  type TmId,
  type TmJson,
  TmPageActions,
  TmPageContexts,
  TmPermissions,
  TmPreferences,
  tmPreferenceKey,
  type TmReportResult,
  TmServerText,
  TmTelemetry,
  TmTitleStrategy,
  TmUrls,
} from '@tellma/core';
import { TmFormats } from '@tellma/core/entity';
import { TmL10n } from '@tellma/core-ui';
import { TmButton } from '@tellma/core-ui/button';
import type { TmRowId } from '@tellma/core-ui/contracts';
import { TmGrid, TmGridColumn, TmGridDisplayDef, type TmGridRowActivation } from '@tellma/core-ui/grid';
import { TmIcon } from '@tellma/core-ui/icon';
import { tmAriaKeyShortcuts, type TmKeys } from '@tellma/core-ui/keys';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';

// The credit-review page, `/{t}/credit-review` under Financials (spec 0024
// §13, spec 0027 §2): the work queue of the customers near or over their
// credit limit. Its threshold, the share of a customer's limit from which
// the customer is listed, is the user's own preference, remembered behind
// their writes (spec 0025 §9). Run review runs the coded credit exposure
// report (spec 0033 §11) with that threshold, which the server applies, and
// lists its rows, least headroom first, each opening its customer.
//
// The page is spec 0026 §2's example of what a distribution writes: a page
// context of its own (kind `custom`, its state the threshold and the last
// run's count, which replaces the route host's), one primary page action
// with a shortcut, which the toolbar button invokes through the dispatcher
// as every view does, and the `acme.credit-exposure.run` event each run
// records. A run that fails shows the platform's error dialog, Report this
// problem included; a run the user leaves the page during is aborted, and
// shows nothing over the page they went to.
//
// It is also the example of a page over a report's rows: it calls the
// report's own action, whose securable the page's declaration names, so a
// user without the report's grant meets the refusal in the page's place and
// no launcher entry. It writes the amounts and the names with the services
// every list writes its cells by, so they read as they do on the report's
// own page: `tm-report-cell` would download the whole reports entry point,
// and the details kit behind it, to write five values.

/** The threshold the page lists customers from, as a percentage of their credit limit. */
const THRESHOLD = tmPreferenceKey<number>('acme.creditReview.threshold', 'write-behind', 90);

/** The thresholds the page offers, in percent. */
const THRESHOLDS = [75, 90, 100] as const;

/** The page action that runs the review. */
const RUN = 'acme.credit-review.run';

/** Run review's shortcut. */
const RUN_KEYS: TmKeys = 'Mod+Shift+A';

/** The page's route template, as its context names it. */
const ROUTE = '/:t/credit-review';

/** The credit exposure report's action, which the page runs. */
const REPORT = 'acme-reports/credit-exposure';

/** The entity the queue's rows open. */
const CUSTOMER = 'acme.Customer';

/** The report's columns the queue reads, by the label keys the report gives them. */
const COLUMNS = {
  customer: 'Acme_Report_CreditExposure_Customer',
  limit: 'Acme_Report_CreditExposure_CreditLimit',
  outstanding: 'Acme_Report_CreditExposure_Open',
  headroom: 'Acme_Report_CreditExposure_Headroom',
} as const;

/** The fraction digits the amounts show, as the report's own page writes them. */
const SCALE = 4;

/** One customer in the queue. */
interface AcmeCreditRow {
  /** The customer's id. */
  readonly id: TmId;
  /** The customer's page; `null` for a user who may not open it. */
  readonly url: string | null;
  /** The customer's name. */
  readonly name: TmDisplayNameParts;
  /** The credit limit. */
  readonly limit: TmDecimal;
  /** The open invoices' amount. */
  readonly outstanding: TmDecimal;
  /** The share of the limit in use, as a fraction. */
  readonly utilization: number;
  /** What is left of the limit; negative over it. */
  readonly headroom: TmDecimal;
}

/** The queue's number columns, in order. */
const AMOUNTS = ['limit', 'outstanding', 'utilization', 'headroom'] as const;

/** What a run listed: the threshold it ran with, and the report's answer. */
interface AcmeCreditReview {
  /** The threshold, which the user may change while the queue shows. */
  readonly threshold: number;
  /** The report's answer. */
  readonly result: TmReportResult;
}

/**
 * The share of a credit limit in use, rounded down to the tenth of a percent
 * the queue shows, so a customer just under their limit never reads as at it.
 * It divides whole units of the two amounts, as the server compares them:
 * through binary numbers, a customer exactly at a limit of 1048.63 would
 * read as 99.9%.
 *
 * @param outstanding - The amount in use.
 * @param limit - The limit, which the report lists only above zero.
 * @returns The share, as a fraction.
 */
function shareOf(outstanding: TmDecimal, limit: TmDecimal): number {
  // --- Both amounts as counts of the smaller of their two units ---
  const digits = (value: TmDecimal): number => value.split('.')[1]?.length ?? 0;
  const scale = Math.max(digits(outstanding), digits(limit));
  const units = (value: TmDecimal): bigint => BigInt(value.replace('.', '')) * 10n ** BigInt(scale - digits(value));
  // --- The tenths of a percent, in whole numbers; the division drops the rest, which below zero is up ---
  const [used, whole] = [units(outstanding) * 1000n, units(limit)];
  const tenths = used / whole;
  return Number(used < 0n && used % whole !== 0n ? tenths - 1n : tenths) / 1000;
}

/** The credit-review page: its title, the threshold its queue starts at, Run review, and the customers the last run listed. */
@Component({
  selector: 'acme-credit-review-page',
  imports: [RouterLink, TmButton, TmGrid, TmGridColumn, TmGridDisplayDef, TmDisplayName, TmIcon, TmPageHeader, TmSegment, TmSegmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    /* The page fills main, and the queue scrolls in what the header leaves. */
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      block-size: 100%;
      min-block-size: 0;
    }

    .acme-credit-review__queue {
      flex: 1 1 auto;
      min-block-size: 0;
    }

    .acme-credit-review__customer {
      color: inherit;
    }

    /* The run's line keeps its box from the first frame, so the count's arrival moves nothing. */
    .acme-credit-review__summary {
      min-block-size: 1lh;
      margin: 0;
      padding-inline: var(--page-header-padding-x);
    }
  `,
  template: `
    <!-- The title, Run review in the toolbar, then the threshold in the band below them. -->
    <tm-page-header>
      <h1 tmPageTitle tabindex="-1">{{ title() }}</h1>
      <button tmButton tmPageToolbar variant="primary" type="button" [pending]="running()" [attr.aria-keyshortcuts]="keys" (click)="run()">
        <tm-icon name="play" />
        {{ runLabel() }}
      </button>
      <div tmPageHeaderBand>
        <tm-segmented [ariaLabel]="thresholdLabel()" [value]="threshold()" (valueChange)="choose($event)">
          @for (percent of thresholds; track percent) {
            <tm-segment [value]="percent" [label]="percent + '%'" />
          }
        </tm-segmented>
      </div>
    </tm-page-header>

    <!-- The last run's count and the threshold it ran with, announced politely. -->
    <p class="acme-credit-review__summary" role="status">{{ summary() }}</p>

    <!-- The queue: the customers the last run listed, each row opening its customer. -->
    @if (rows().length > 0) {
      <tm-grid
        class="acme-credit-review__queue"
        gridId="acme.credit-review"
        [data]="rows()"
        [rowId]="rowId"
        [readonly]="true"
        [rowHeaders]="false"
        [rowActivation]="opens() ? 'row' : 'none'"
        (rowActivate)="open($event)"
      >
        <tm-grid-column key="customer" [header]="labels.customer()" [flex]="1.6" [minWidth]="160">
          <ng-template tmGridDisplay let-row="row">
            @let customer = rowOf(row);
            @if (customer.url; as url) {
              <a class="acme-credit-review__customer" tabindex="-1" [routerLink]="url"><tm-display-name [parts]="customer.name" /></a>
            } @else {
              <tm-display-name [parts]="customer.name" />
            }
          </ng-template>
        </tm-grid-column>
        <!-- The amounts and the share, each isolated left to right, as the report's own page writes its numbers. -->
        @for (amount of amounts; track amount) {
          <tm-grid-column [key]="amount" [header]="labels[amount]()" [width]="140" align="right">
            <ng-template tmGridDisplay let-row="row">
              <bdi dir="ltr">{{ textOf(rowOf(row), amount) }}</bdi>
            </ng-template>
          </tm-grid-column>
        }
      </tm-grid>
    }
  `,
})
export default class AcmeCreditReviewPage {
  /** The user's preferences in the routed tenant. */
  readonly #preferences = inject(TmPreferences);

  /** The API, which the run reads through. */
  readonly #api = inject(TmApi);

  /** The entities' metadata, which the customers' names are written by. */
  readonly #entities = inject(TmEntities);

  /** The display names, which the customers' are written with. */
  readonly #names = inject(TmDisplayNames);

  /** The typed values' formats, which the amounts are written with. */
  readonly #formats = inject(TmFormats);

  /** The locale's formats, which the share is written with. */
  readonly #l10n = inject(TmL10n);

  /** The app's telemetry, which records each run. */
  readonly #telemetry = inject(TmTelemetry);

  /** The server's strings. */
  readonly #text = inject(TmServerText);

  /** The page's injector, which the error presenter is read from. */
  readonly #injector = inject(Injector);

  /** The router, which a row's activation opens its customer with. */
  readonly #router = inject(Router);

  /** The app's URLs. */
  readonly #urls = inject(TmUrls);

  /** The page actions: the run's registration and its dispatcher. */
  readonly #actions = inject(TmPageActions);

  /** The page's title, as the route names it. */
  protected readonly title = inject(TmTitleStrategy).pageTitle;

  /** The threshold control's name. */
  protected readonly thresholdLabel = this.#text.message('Acme_CreditReview_Threshold');

  /** Run review's label. */
  protected readonly runLabel = this.#text.message('Acme_CreditReview_Run');

  /** Run review's shortcut, as `aria-keyshortcuts` names it on this platform. */
  protected readonly keys = tmAriaKeyShortcuts(RUN_KEYS);

  /** The threshold the user last chose. */
  protected readonly threshold = this.#preferences.get(THRESHOLD);

  /** The thresholds offered. */
  protected readonly thresholds = THRESHOLDS;

  /** Whether the run is in flight, as the dispatcher reports it. */
  protected readonly running = computed(() => this.#actions.running().has(RUN));

  /** The queue's headers: the report's own labels, with the page's for the outstanding amount and the share. */
  protected readonly labels = {
    customer: this.#text.message(COLUMNS.customer),
    limit: this.#text.message(COLUMNS.limit),
    outstanding: this.#text.message('Acme_CreditReview_Outstanding'),
    utilization: this.#text.message('Acme_CreditReview_Utilization'),
    headroom: this.#text.message(COLUMNS.headroom),
  };

  /** The queue's number columns, in order. */
  protected readonly amounts = AMOUNTS;

  /** Whether the user may open the customers' pages. */
  protected readonly opens = inject(TmPermissions).allows(CUSTOMER, 'details');

  /** What the last run listed, or `null` before the first. */
  readonly #review = signal<AcmeCreditReview | null>(null);

  /** How many customers the last run listed, or `null` before the first. */
  readonly #reviewed = computed(() => this.#review()?.result.table?.rows.rows.length ?? null);

  /** The queue: the last run's rows, in the report's order, least headroom first. */
  protected readonly rows = computed(() => {
    const result = this.#review()?.result;
    return result === undefined ? [] : this.#rowsOf(result, this.opens());
  });

  /** The grid's row identity: the customer. */
  protected readonly rowId = (row: AcmeCreditRow): TmRowId => row.id;

  /** The page's data state: loading while a run reads. */
  readonly #status = signal<'loading' | 'ready' | 'error'>('ready');

  /** What went wrong in the last run, for the page's context. */
  readonly #errors = signal<readonly TmContextError[]>([]);

  /** The run in flight, which leaving the page aborts; `null` when none is. */
  #run: AbortController | null = null;

  /** The last run's count and threshold, worded; empty before the first. */
  protected readonly summary = computed(() => {
    const review = this.#review();
    const count = this.#reviewed();
    return review === null || count === null ? '' : this.#text.message('Acme_CreditReview_Reviewed', { count, threshold: review.threshold })();
  });

  /** Publishes the page's context and its run, both ending with the page, which aborts a run in flight. */
  constructor() {
    inject(DestroyRef).onDestroy(() => this.#run?.abort());

    // --- The page context: kind `custom`, which replaces the route host's (spec 0026 §9.2) ---
    inject(TmPageContexts).register({
      kind: 'custom',
      routeTemplate: ROUTE,
      title: this.title,
      status: this.#status.asReadonly(),
      state: computed(() => ({ threshold: this.threshold(), reviewed: this.#reviewed() })),
      errors: this.#errors.asReadonly(),
      actions: signal([]).asReadonly(),
    });

    // --- The page's one primary action, with its shortcut ---
    this.#actions.register({
      id: RUN,
      labelKey: 'Acme_CreditReview_Run',
      icon: 'play',
      group: 'primary',
      shortcut: RUN_KEYS,
      invoke: () => this.#runReview(),
    });
  }

  /** Run review's button: invokes the action through the dispatcher, as every view does. */
  protected run(): void {
    void this.#actions.invoke(RUN, {}, 'user');
  }

  /**
   * Remembers a threshold the user chose.
   *
   * @param percent - The threshold, or `null` when nothing is selected.
   */
  protected choose(percent: number | null): void {
    if (percent !== null) {
      this.#preferences.set(THRESHOLD, percent);
    }
  }

  /**
   * A row as the queue's templates read it, since the grid's display
   * templates type their row as unknown.
   *
   * @param row - The row.
   * @returns The customer.
   */
  protected rowOf(row: unknown): AcmeCreditRow {
    return row as AcmeCreditRow;
  }

  /**
   * One of a row's numbers as text: an amount in the locale's digits at the
   * report's scale, exactly, or the share as a percentage.
   *
   * @param row - The row.
   * @param amount - The number's column.
   * @returns The text.
   */
  protected textOf(row: AcmeCreditRow, amount: (typeof AMOUNTS)[number]): string {
    return amount === 'utilization'
      ? this.#l10n.formatNumber(row.utilization, { percent: true, minDecimals: 1, maxDecimals: 1 })
      : this.#formats.text(row[amount], { type: 'decimal', nullable: false, scale: SCALE }, 'grid');
  }

  /**
   * Opens a row's customer, in this tab or a new one.
   *
   * @param activation - The grid's activation.
   */
  protected open(activation: TmGridRowActivation<AcmeCreditRow>): void {
    const url = activation.row.url;
    if (url === null) {
      return;
    }
    if (activation.newTab) {
      window.open(url, '_blank', 'noopener');
    } else {
      void this.#router.navigateByUrl(url);
    }
  }

  /**
   * The queue's rows of a run's answer.
   *
   * @param result - The report's answer.
   * @param opens - Whether the user may open the customers' pages.
   * @returns The rows, in the answer's order.
   */
  #rowsOf(result: TmReportResult, opens: boolean): readonly AcmeCreditRow[] {
    // --- Where each of the report's columns the queue shows sits in a row ---
    const ordinalsOf = (labelKey: string): readonly number[] => {
      const ordinals = result.table?.columnOrdinals[result.columns.findIndex((column) => column.labelKey === labelKey)];
      if (ordinals === undefined) {
        throw new Error(`The credit exposure report answered without its column '${labelKey}'.`);
      }
      return ordinals;
    };
    const nameAt = ordinalsOf(COLUMNS.customer);
    const [limitAt, outstandingAt, headroomAt] = [COLUMNS.limit, COLUMNS.outstanding, COLUMNS.headroom].map((key) => ordinalsOf(key)[0]!) as [number, number, number];

    // --- The name's columns, which come in the order the display names read them, under the wire names the metadata gives them ---
    const customer = this.#entities.loaded() ? this.#entities.get(CUSTOMER) : null;
    const properties = customer === null ? [] : this.#names.select(CUSTOMER).map((path) => customer.property(path)?.json ?? path);
    // Without the metadata, which a failed load leaves out, the customer reads as the report's first name for them, else their id.
    const nameOf = (row: readonly TmJson[]): TmDisplayNameParts =>
      customer === null
        ? { prefix: null, name: String(row[nameAt[1] ?? -1] ?? row[nameAt[0]!]) }
        : this.#names.parts(CUSTOMER, Object.fromEntries(properties.map((name, index) => [name, row[nameAt[index]!] ?? null])))();

    // --- One customer per row, with the share of the limit in use worked out from the two amounts ---
    return (result.table?.rows.rows ?? []).map((row) => {
      const id = row[nameAt[0]!] as TmId;
      const [limit, outstanding, headroom] = [row[limitAt], row[outstandingAt], row[headroomAt]] as [TmDecimal, TmDecimal, TmDecimal];
      const utilization = shareOf(outstanding, limit);
      const url = opens ? this.#urls.details(CUSTOMER, id) : null;
      return { id, url, name: nameOf(row), limit, outstanding, utilization, headroom };
    });
  }

  /**
   * Runs the review: the credit exposure report as of today, the report's
   * own default, with the customers from the chosen share of their limit.
   * It records the run and lists the customers. A failed read shows the
   * platform's error dialog for an action, from which the user can report
   * the problem. A run the page's end aborts shows nothing.
   *
   * @returns `done`, `cancelled` when the page ended first, or `failed` with the error.
   */
  async #runReview(): Promise<TmActionResult> {
    const run = new AbortController();
    this.#run = run;
    this.#status.set('loading');
    this.#errors.set([]);
    // The customers' names are written by the entities' metadata, which loads beside the run; a run doesn't fail for it.
    const metadata = this.#entities.load().catch(() => undefined);
    try {
      const threshold = this.threshold();
      const result = await this.#api.read<TmReportResult>(REPORT, { minimumUtilizationPercent: threshold }, { signal: run.signal });
      await metadata;
      this.#review.set({ threshold, result });
      const rows = this.#reviewed() ?? 0;
      this.#status.set('ready');
      this.#telemetry.event('acme.credit-exposure.run', { kind: 'summary', rows });
      return { outcome: 'done', data: { rows } };
    } catch (error: unknown) {
      // The page ended while the run read: nothing is shown over the page the user went to.
      if (run.signal.aborted) {
        return { outcome: 'cancelled' };
      }
      this.#status.set('error');
      if (!(error instanceof TmApiError)) {
        throw error;
      }
      this.#errors.set([
        { source: 'request', code: error.code, message: this.#text.message('Acme_CreditReview_Failed')(), ...(error.traceId !== '' && { traceId: error.traceId }) },
      ]);
      const { TmErrorPresenter } = await import('@tellma/core/errors');
      await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: CUSTOMER, mutation: false });
      return { outcome: 'failed', error };
    }
  }
}
