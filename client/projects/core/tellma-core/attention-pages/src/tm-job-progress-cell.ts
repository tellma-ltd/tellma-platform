// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { LocationStrategy } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, Injector, runInInjectionContext } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { TmLocalization, TmUrls } from '@tellma/core';
import { TmAttentionText, ɵtmJobOwner } from '@tellma/core/attention-rows';
import { TmL10n } from '@tellma/core-ui';
import { TmProgressBar } from '@tellma/core-ui/progress';

import { TmAttentionCell } from './tm-attention-cell';
import { tmRegisterAttentionCellsStrings } from './tm-attention-cells-strings';

// The Jobs page's progress cell (spec 0028 §10.5), by the job's status: the
// bar and the percent while running; the error's message when failed or
// held; a Review link to the record that owns the job while it waits for
// confirmation (spec 0020 §3.8), which falls back to the job's own page; and
// "Waiting to start" before it starts. A finished or stopped job's cell is
// empty: its status column says it all. Its column is the progress percent;
// the status, the messages' keys and arguments and the handler key are
// selected beside it.

/**
 * The Jobs page's progress cell: a running job's bar and percent, a failed
 * or held job's error, a confirmation-waiting job's Review link, or a
 * pending job's "Waiting to start".
 */
@Component({
  selector: 'tm-job-progress-cell',
  imports: [TmProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @switch (status()) {
      @case ('Running') {
        <tm-progress-bar class="tm-job-progress-cell__bar" [value]="percentValue()" [label]="barLabel()" />
        @if (percent(); as shown) {
          <span class="tm-job-progress-cell__percent">{{ shown }}</span>
        }
      }
      @case ('Pending') {
        <span class="tm-job-progress-cell__text">{{ waiting() }}</span>
      }
      @case ('PendingConfirmation') {
        <!-- A real link to the job's page; a plain click opens the owning record when there is one. -->
        <a class="tm-job-progress-cell__link" [attr.href]="jobHref()" (click)="review($event)">{{ reviewText() }}</a>
      }
      @default {
        @if (error(); as message) {
          <span class="tm-job-progress-cell__text">{{ message }}</span>
        }
      }
    }
  `,
  host: { class: 'tm-job-progress-cell' },
  styles: `
    /* One line at the row's height: the bar takes what the percent leaves. */
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-inline-size: 0;
      white-space: nowrap;
    }

    .tm-job-progress-cell__bar {
      flex: 1 1 auto;
      min-inline-size: var(--space-8);
    }

    .tm-job-progress-cell__percent {
      flex: none;
      font-variant-numeric: tabular-nums;
    }

    .tm-job-progress-cell__text {
      min-inline-size: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--text-secondary);
    }
  `,
})
export class TmJobProgressCell extends TmAttentionCell<number | null> {
  /** The app's localization. */
  readonly #l10n = inject(TmLocalization);

  /** The number formats. */
  readonly #numbers = inject(TmL10n);

  /** The attention surfaces' server text. */
  readonly #text = inject(TmAttentionText);

  /** The app's URLs. */
  readonly #urls = inject(TmUrls);

  /** The router, which Review navigates with. */
  readonly #router = inject(Router);

  /** Writes an app URL as the address bar shows it. */
  readonly #location = inject(LocationStrategy);

  /** The cell's injector, which the owner lookup runs in. */
  readonly #injector = inject(Injector);

  /** The job's status, such as `Running`. */
  protected readonly status = computed(() => this.row().get('Status'));

  /** The percent the bar fills; `null` sweeps it, before the job reports one. */
  protected readonly percentValue = computed(() => {
    const value = this.value();
    return typeof value === 'number' ? value : null;
  });

  /** The bar's accessible name: the column's label. */
  protected readonly barLabel = computed(() => this.column()?.label() ?? '');

  /** The percent beside the bar, in the reader's number format; `null` before the job reports one. */
  protected readonly percent = computed(() => {
    const value = this.percentValue();
    return value === null ? null : this.#numbers.formatNumber(value / 100, { percent: true });
  });

  /** The error's message, rebuilt when the row changes. */
  readonly #error = computed(() => {
    const row = this.row();
    const code = row.get('ErrorCode');
    const args = row.get('ErrorArgumentsJson');
    return this.#text.jobMessage(typeof code === 'string' ? code : null, typeof args === 'string' ? args : null);
  });

  /** A failed or held job's error message, which follows the language; `null` without one. */
  protected readonly error = computed(() => this.#error()());

  /** The job's page as an app URL. */
  readonly #jobUrl = computed(() => this.#urls.details('core.Job', this.row().id));

  /** The job's page, as the address bar shows it. */
  protected readonly jobHref = computed(() => this.#location.prepareExternalUrl(this.#jobUrl()));

  /** "Waiting to start". */
  protected readonly waiting = this.#l10n.ɵtext('tm.attentionCells.waiting');

  /** "Review". */
  protected readonly reviewText = this.#l10n.ɵtext('tm.attentionCells.review');

  /** Creates the cell, which registers the cells' strings. */
  constructor() {
    super();
    tmRegisterAttentionCellsStrings(this.#l10n);
  }

  /**
   * Review's plain click opens the record that owns the job, or the job's
   * page without one; a modified click opens the link's own address, the
   * job's page, as the browser does. A user who moved on while the owner
   * was looked up stays where they went.
   *
   * @param event - The click.
   */
  protected review(event: MouseEvent): void {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    const handlerKey = this.row().get('HandlerKey');
    const fallback = this.#jobUrl();
    // The lookup ends with the first navigation that starts meanwhile, the user's own.
    const life = new AbortController();
    const moved = this.#router.events.subscribe((navigation) => navigation instanceof NavigationStart && life.abort());
    const owner =
      typeof handlerKey === 'string'
        ? runInInjectionContext(this.#injector, () => ɵtmJobOwner({ id: this.row().id, handlerKey }, life.signal))
        : Promise.resolve(null);
    void owner.then((url) => {
      moved.unsubscribe();
      if (!life.signal.aborted) {
        void this.#router.navigateByUrl(url ?? fallback);
      }
    });
  }
}
