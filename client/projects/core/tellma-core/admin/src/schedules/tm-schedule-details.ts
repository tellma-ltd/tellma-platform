// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TmDisplayNames, type TmEntityType, TmLocalization } from '@tellma/core';
import { TmAlert } from '@tellma/core-ui/alert';
import { TmBadge } from '@tellma/core-ui/badge';
import { TmInput } from '@tellma/core-ui/input';
import { injectTmDetails, TmDetailsKit } from '@tellma/core/details';

import { TmJsonField } from '../json/tm-json-field';
import { TmTimeZoneField } from '../locale/tm-locale-fields';
import { ɵTmJobHandlerField } from './tm-job-handler';
import { tmRegisterScheduleStrings } from './tm-schedule-strings';
import { ɵTmScheduleStatus } from './tm-schedule-status';

// The schedule page's layout (spec 0032 §9): the warning of a paused
// schedule, then one card of its fields, the status aside and the audit
// card. A built-in schedule, whose id is in spec 0020 §7.1's reserved band,
// shows a "Built-in" badge in the title row and locks every field but its
// names, its cron expression and its time zone, as the server does; its
// actions hide or disable through the declaration's `visible` and the
// `permissions` extra, so the layout draws none of them. The cron
// expression is mono and left to right, with its hint. The time zone is
// nullable, "Tenant default (…)" standing for the tenant's zone. The
// layout loads in a chunk of its own when a schedule's page first opens,
// never with the admin entry point.

/** The highest id of the reserved band of built-in schedules. */
const LAST_BUILT_IN = 999;

/** The paused reasons the notice explains, each a key under `tm.admin.schedules.paused`. */
const PAUSED_REASONS: ReadonlySet<string> = new Set(['OwnerInactive', 'Exhausted', 'HandlerRetired']);

/**
 * The schedule page's layout: the paused notice, the schedule's fields,
 * its status and its audit. Internal: the core feature's Schedules
 * declaration loads it.
 */
@Component({
  selector: 'tm-schedule-details',
  imports: [FormField, TmAlert, TmBadge, TmDetailsKit, TmInput, TmJsonField, TmTimeZoneField, ɵTmJobHandlerField, ɵTmScheduleStatus],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: contents;
    }

    /* The cron expression: mono, in both modes. */
    .tm-schedule-details__cron {
      font-family: var(--font-mono);
    }
  `,
  template: `
    <!-- A built-in schedule's badge, in the title row. -->
    <ng-template tmDetailsTitleExtra>
      @if (builtIn()) {
        <tm-badge tone="neutral" data-tm-schedule-built-in>{{ builtInText() }}</tm-badge>
      }
    </ng-template>

    @if (paused(); as notice) {
      <!-- Why the schedule is paused, and what brings it back. -->
      <tm-alert kind="warning" data-tm-schedule-paused>{{ notice }}</tm-alert>
    }

    <tm-details-card>
      <tm-field path="Name" />
      <tm-field path="Code" [readonly]="builtIn()" />
      <tm-job-handler-field path="HandlerKey" [readonly]="builtIn()" />
      <!-- The cron expression, mono and left to right, with its hint. -->
      <tm-field path="CronExpression" hintKey="tm.admin.schedules.cronHint">
        <ng-template tmFieldView let-value>
          <span class="tm-schedule-details__cron" dir="ltr">{{ value }}</span>
        </ng-template>
        <ng-template tmFieldEdit let-field let-label="label">
          <input tmInput class="tm-input--boxed tm-schedule-details__cron" dir="ltr" spellcheck="false" maxlength="128" [formField]="textField(field)" [attr.aria-label]="label" />
        </ng-template>
      </tm-field>
      <tm-time-zone-field path="TimeZoneId" />
      <tm-field path="MissedPolicy" [readonly]="builtIn()" />
      <tm-field path="OverlapPolicy" [readonly]="builtIn()" />
      <tm-field path="CatchUpWindowMinutes" [readonly]="builtIn()" />
      <tm-field path="RunAsUser" />
      <tm-json-field path="ArgumentsJson" [readonly]="builtIn()" [span]="2" />
    </tm-details-card>

    <!-- The schedule's state: its next and last runs and its last job. -->
    <tm-details-aside titleKey="tm.admin.schedules.status">
      <tm-schedule-status />
    </tm-details-aside>

    <tm-details-audit />
  `,
})
export class TmScheduleDetails {
  readonly #l10n = inject(TmLocalization);
  readonly #names = inject(TmDisplayNames);

  /** The record. */
  readonly #details = injectTmDetails<TmEntityType<'core.Schedule'>>();

  /** Whether the schedule is a built-in: a stored one in the reserved band. */
  protected readonly builtIn = computed(() => {
    const id = this.#details.id();
    return typeof id === 'number' && id <= LAST_BUILT_IN;
  });

  /** "Built-in". */
  protected readonly builtInText = this.#l10n.ɵtext('tm.admin.schedules.builtIn');

  /** The paused notice of the stored schedule, the user it runs as named; `null` while it runs. */
  protected readonly paused = computed(() => {
    const schedule = this.#details.entity() as Readonly<Record<string, unknown>> | undefined;
    const reason = schedule?.['pausedReason'];
    if (typeof reason !== 'string' || !PAUSED_REASONS.has(reason)) {
      return null;
    }
    const ownerId = schedule?.['runAsUserId'];
    const owner = typeof ownerId === 'number' ? this.#details.related.get('core.User', ownerId) : undefined;
    const name = owner !== undefined ? this.#names.of('core.User', owner)() : typeof ownerId === 'number' ? (this.#names.label('core.User', ownerId)() ?? '') : '';
    return this.#l10n.ɵtext(`tm.admin.schedules.paused.${reason}`, { name })();
  });

  /** Registers the strings. */
  constructor() {
    tmRegisterScheduleStrings(this.#l10n);
  }

  /**
   * The field as the text input binds it.
   *
   * @param field - The field the edit template receives.
   * @returns The same field, typed as text.
   */
  protected textField(field: FieldTree<unknown>): FieldTree<string> {
    return field as FieldTree<string>;
  }
}
