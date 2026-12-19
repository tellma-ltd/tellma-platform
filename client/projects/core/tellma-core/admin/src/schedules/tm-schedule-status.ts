// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, type Signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type TmId, type TmJson, TmLocalization, type TmQueryRowSet, TmUrls, type TmValueDescriptor } from '@tellma/core';
import { TmRelativeTime } from '@tellma/core-ui/relative-time';
import { injectTmDetails } from '@tellma/core/details';
import { TmValue } from '@tellma/core/entity';

import { tmRegisterScheduleStrings } from './tm-schedule-strings';

// The schedule page's status aside (spec 0032 §9), from the `state` details
// extra (spec 0020 §7.8), a row set of the schedule's state: Next run, in
// the display zone with how long until it, or "Not scheduled" when the
// schedule has no next run; Last run, Last occurrence and Last skipped; and
// Last job, a link to the job's page. Every term always shows, a missing
// value as the details view's dash, so the aside keeps one height whatever
// the state holds.

/** A schedule's state, as the aside reads it from the extra. */
export interface ɵTmScheduleState {
  /** When the schedule next fires; `null` when it never will, as while paused or inactive. */
  readonly nextDueAt: string | null;
  /** When it last fired. */
  readonly lastFiredAt: string | null;
  /** The occurrence it last fired for. */
  readonly lastScheduledFor: string | null;
  /** When it last skipped an occurrence. */
  readonly lastSkippedAt: string | null;
  /** The last job it started: a number, or decimal text for a `long` id. */
  readonly lastJobId: TmId | null;
}

/** An instant's value descriptor, which formats it in the display zone. */
const INSTANT: TmValueDescriptor = { type: 'instant', nullable: true };

/**
 * A schedule's state from the `state` extra's row set: the row whose
 * `ScheduleId` is the schedule's, else the only row. Internal: exported for
 * the specs.
 *
 * @param extra - The extra, as the details read returned it.
 * @param id - The schedule's id.
 * @returns The state, or `null` when the extra holds no row of it.
 */
export function ɵtmScheduleState(extra: TmJson | undefined, id: unknown): ɵTmScheduleState | null {
  if (typeof extra !== 'object' || extra === null || Array.isArray(extra)) {
    return null;
  }
  const set = extra as unknown as Partial<TmQueryRowSet>;
  if (!Array.isArray(set.columns) || !Array.isArray(set.rows)) {
    return null;
  }
  // The columns by their names, whatever their case.
  const index = new Map(set.columns.map((column, at) => [column.name.toLowerCase(), at]));
  const cell = (row: readonly TmJson[], name: string): TmJson => row[index.get(name.toLowerCase()) ?? -1] ?? null;
  const row = set.rows.find((candidate) => String(cell(candidate, 'ScheduleId')) === String(id)) ?? (set.rows.length === 1 ? set.rows[0] : undefined);
  if (row === undefined) {
    return null;
  }
  const text = (name: string): string | null => {
    const value = cell(row, name);
    return typeof value === 'string' && value !== '' ? value : null;
  };
  const job = cell(row, 'LastJobId');
  return {
    nextDueAt: text('NextDueAt'),
    lastFiredAt: text('LastFiredAt'),
    lastScheduledFor: text('LastScheduledFor'),
    lastSkippedAt: text('LastSkippedAt'),
    lastJobId: typeof job === 'number' || (typeof job === 'string' && job !== '') ? (job as TmId) : null,
  };
}

/**
 * The status aside of the schedule page: its next run, last run, last
 * occurrence, last skip and last job. Internal: the schedule page's layout
 * renders it in its aside.
 */
@Component({
  selector: 'tm-schedule-status',
  imports: [RouterLink, TmRelativeTime, TmValue],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-schedule-status' },
  styles: `
    :host {
      display: block;
    }

    .tm-schedule-status__list {
      display: grid;
      gap: var(--space-3);
      margin: 0;
    }

    .tm-schedule-status__term {
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }

    .tm-schedule-status__value {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-1) var(--space-2);
      align-items: baseline;
      margin: 0;
      min-block-size: 1lh;
    }

    .tm-schedule-status__relative {
      color: var(--text-secondary);
    }
  `,
  template: `
    <dl class="tm-schedule-status__list">
      <!-- Next run: when, and how long until it; or that the schedule has none. -->
      <div>
        <dt class="tm-schedule-status__term">{{ text.nextRun() }}</dt>
        <dd class="tm-schedule-status__value" data-tm-schedule-next>
          @if (state()?.nextDueAt; as next) {
            <tm-value [property]="instant" [value]="next" />
            <tm-relative-time class="tm-schedule-status__relative" [value]="next" textStyle="long" />
          } @else {
            {{ text.notScheduled() }}
          }
        </dd>
      </div>
      <!-- The last run, occurrence and skip, each a dash when it never happened. -->
      <div>
        <dt class="tm-schedule-status__term">{{ text.lastRun() }}</dt>
        <dd class="tm-schedule-status__value"><tm-value [property]="instant" [value]="state()?.lastFiredAt ?? null" /></dd>
      </div>
      <div>
        <dt class="tm-schedule-status__term">{{ text.lastOccurrence() }}</dt>
        <dd class="tm-schedule-status__value"><tm-value [property]="instant" [value]="state()?.lastScheduledFor ?? null" /></dd>
      </div>
      <div>
        <dt class="tm-schedule-status__term">{{ text.lastSkipped() }}</dt>
        <dd class="tm-schedule-status__value"><tm-value [property]="instant" [value]="state()?.lastSkippedAt ?? null" /></dd>
      </div>
      <!-- The last job, opening its page. -->
      <div>
        <dt class="tm-schedule-status__term">{{ text.lastJob() }}</dt>
        <dd class="tm-schedule-status__value" data-tm-schedule-job>
          @if (lastJob(); as job) {
            <a [routerLink]="job.url">{{ job.label }}</a>
          } @else {
            <tm-value [property]="instant" [value]="null" />
          }
        </dd>
      </div>
    </dl>
  `,
})
export class ɵTmScheduleStatus {
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);

  /** The record. */
  readonly #details = injectTmDetails();

  /** An instant's value descriptor. */
  protected readonly instant = INSTANT;

  /** The aside's words. */
  protected readonly text = {
    nextRun: this.#l10n.ɵtext('tm.admin.schedules.nextRun'),
    lastRun: this.#l10n.ɵtext('tm.admin.schedules.lastRun'),
    lastOccurrence: this.#l10n.ɵtext('tm.admin.schedules.lastOccurrence'),
    lastSkipped: this.#l10n.ɵtext('tm.admin.schedules.lastSkipped'),
    lastJob: this.#l10n.ɵtext('tm.admin.schedules.lastJob'),
    notScheduled: this.#l10n.ɵtext('tm.admin.schedules.notScheduled'),
  };

  /** The schedule's state; `null` before the read, for a new schedule and when the extra holds no row. */
  protected readonly state: Signal<ɵTmScheduleState | null> = computed(() => ɵtmScheduleState(this.#details.extras()['state'], this.#details.id()));

  /** The last job's link and its words, such as "Job 42"; `null` without one. */
  protected readonly lastJob = computed(() => {
    const id = this.state()?.lastJobId ?? null;
    return id === null ? null : { url: this.#urls.details('core.Job', id), label: this.#l10n.ɵtext('tm.admin.schedules.job', { id: String(id) })() };
  });

  /** Registers the strings. */
  constructor() {
    tmRegisterScheduleStrings(this.#l10n);
  }
}
