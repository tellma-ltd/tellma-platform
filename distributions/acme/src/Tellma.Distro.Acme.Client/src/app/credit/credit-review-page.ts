// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, Injector, signal } from '@angular/core';
import {
  type TmActionResult,
  TmApi,
  TmApiError,
  type TmContextError,
  TmPageActions,
  TmPageContexts,
  TmPreferences,
  tmPreferenceKey,
  TmServerText,
  TmTelemetry,
  TmTitleStrategy,
} from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmIcon } from '@tellma/core-ui/icon';
import { tmAriaKeyShortcuts, type TmKeys } from '@tellma/core-ui/keys';
import { TmPageHeader } from '@tellma/core-ui/page-header';
import { TmSegment, TmSegmented } from '@tellma/core-ui/segmented';

// The credit-review page, `/{t}/credit-review` under Financials (spec 0024
// §13, spec 0027 §2): the work queue of the customers near or over their
// credit limit. Its threshold, the share of a customer's limit from which
// the customer is listed, is the user's own preference, remembered behind
// their writes (spec 0025 §9). The queue's rows read the credit-exposure
// report, which the coded reports add (spec 0033 §11); until then Run
// review counts the active customers that have a credit limit, the
// customers the review covers.
//
// The page is spec 0026 §2's example of what a distribution writes: a page
// context of its own (kind `custom`, its state the threshold and the last
// run's count, which replaces the route host's), one primary page action
// with a shortcut, which the toolbar button invokes through the dispatcher
// as every view does, and the `acme.credit-exposure.run` event each run
// records. A run that fails shows the platform's error dialog, Report this
// problem included; a run the user leaves the page during is aborted, and
// shows nothing over the page they went to.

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

/** What the review's read returns: the customers' count. */
interface AcmeCountResult {
  /** How many customers the filter matched. */
  readonly count?: number;
}

/** The credit-review page: its title, the threshold its queue starts at, and Run review with the customers it covers. */
@Component({
  selector: 'acme-credit-review-page',
  imports: [TmButton, TmIcon, TmPageHeader, TmSegment, TmSegmented],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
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

    <!-- The last run's count, announced politely. -->
    <p class="acme-credit-review__summary" role="status">{{ summary() }}</p>
  `,
})
export default class AcmeCreditReviewPage {
  /** The user's preferences in the routed tenant. */
  readonly #preferences = inject(TmPreferences);

  /** The API, which the run reads through. */
  readonly #api = inject(TmApi);

  /** The app's telemetry, which records each run. */
  readonly #telemetry = inject(TmTelemetry);

  /** The server's strings. */
  readonly #text = inject(TmServerText);

  /** The page's injector, which the error presenter is read from. */
  readonly #injector = inject(Injector);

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

  /** The customers the last run counted, or `null` before the first. */
  readonly #reviewed = signal<number | null>(null);

  /** The page's data state: loading while a run reads. */
  readonly #status = signal<'loading' | 'ready' | 'error'>('ready');

  /** What went wrong in the last run, for the page's context. */
  readonly #errors = signal<readonly TmContextError[]>([]);

  /** The run in flight, which leaving the page aborts; `null` when none is. */
  #run: AbortController | null = null;

  /** The last run's count, worded; empty before the first. */
  protected readonly summary = computed(() => {
    const count = this.#reviewed();
    return count === null ? '' : this.#text.message('Acme_CreditReview_Reviewed', { count })();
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
      invoke: () => this.#review(),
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
   * Runs the review: counts the active customers that have a credit limit,
   * records the run, and shows the count. A failed read shows the
   * platform's error dialog for an action, from which the user can report
   * the problem. A run the page's end aborts shows nothing.
   *
   * @returns `done`, `cancelled` when the page ended first, or `failed` with the error.
   */
  async #review(): Promise<TmActionResult> {
    const run = new AbortController();
    this.#run = run;
    this.#status.set('loading');
    this.#errors.set([]);
    try {
      const result = await this.#api.read<AcmeCountResult>(
        'customers/query',
        { select: 'Id', filters: ['CreditLimit > 0'], take: 1, includeCount: true },
        { signal: run.signal },
      );
      const rows = result.count ?? 0;
      this.#reviewed.set(rows);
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
      await this.#injector.get(TmErrorPresenter).present(error, { kind: 'action', entity: 'acme.Customer' });
      return { outcome: 'failed', error };
    }
  }
}
