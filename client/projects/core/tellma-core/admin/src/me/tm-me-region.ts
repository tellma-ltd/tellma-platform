// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import {
  TmApiError,
  type TmDigitStyle,
  TmDeviceZone,
  TmLaunchCache,
  TmLocalization,
  type TmProblemError,
  TmUrls,
  ɵTM_STATE_PARTS,
  type ɵTmLocaleFailure,
  type ɵTmLocaleMember,
  type ɵTmLocaleStored,
} from '@tellma/core';
import { TmButton } from '@tellma/core-ui/button';
import { TmCard } from '@tellma/core-ui/card';
import { TmCheckbox } from '@tellma/core-ui/checkbox';
import { TmFormField } from '@tellma/core-ui/form-field';

import { TmCalendarField, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField } from '../locale/tm-locale-fields';
import { tmRegisterAdminStrings } from '../tm-admin-strings';
import { tmRegisterMeStrings } from './tm-me-strings';
import { tmMeTenant } from './tm-me-tenant';

// The body of My settings' Language & region section (spec 0032 §8.3), in a
// chunk of its own that the hub loads as the section renders: one card of
// always-editable locale fields, with no Edit, Save or draft, and the save's
// status line under it. Each field is standalone, seeded from the stored
// `me` document under the choices the locale write still stands behind, so
// a change shows at once and stays shown while its write is queued. A
// change goes through the localization service, which applies it and
// queues the coalesced `users/me/locale` write; "Tenant default" sends the
// member in `reset`. The status line is the routed tenant's: a refused
// write marks its field invalid with the server's message and offers Try
// again, and another tenant's refusal shows nothing here. A frozen tenant disables the
// fields that write to it; the automatic time zone is this device's alone,
// so it stays live.

/** The member of each wire name a `users/me/locale` error path carries. */
const MEMBERS: readonly ɵTmLocaleMember[] = ['language', 'calendar', 'timeZone', 'region', 'digits'];

/** Each member's field on the stored profile. */
const STORED: Readonly<Record<ɵTmLocaleMember, 'preferredLanguage' | 'preferredCalendar' | 'preferredTimeZone' | 'preferredRegion' | 'preferredDigits'>> = {
  language: 'preferredLanguage',
  calendar: 'preferredCalendar',
  timeZone: 'preferredTimeZone',
  region: 'preferredRegion',
  digits: 'preferredDigits',
};

/**
 * The automatic time zone: whether this device's zone changes the user's
 * time zone by itself. It reads and writes this device's choice only, and
 * shows a click at once, going back if the device refuses it.
 */
@Component({
  selector: 'tm-auto-time-zone',
  imports: [TmCheckbox, TmFormField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-auto-time-zone' },
  styles: `
    :host {
      display: block;
    }
  `,
  template: `
    <tm-form-field [hint]="hint()">
      <tm-checkbox [checked]="checked()" (checkedChange)="toggle($event)">{{ label() }}</tm-checkbox>
    </tm-form-field>
  `,
})
export class TmAutoTimeZone {
  readonly #zone = inject(TmDeviceZone);
  readonly #l10n = inject(TmLocalization);

  /** The value clicked and not yet stored, or `null` while none waits. */
  readonly #clicked = signal<boolean | null>(null);

  /** The writes started, so only the latest one's end shows the stored value again. */
  #writes = 0;

  /** The checkbox's value: the click waiting, else the device's stored choice. */
  protected readonly checked = computed(() => this.#clicked() ?? this.#zone.auto());

  /** The checkbox's label. */
  protected readonly label = this.#l10n.ɵtext('tm.admin.me.autoTimeZone');

  /** The hint: the choice is this device's. */
  protected readonly hint = this.#l10n.ɵtext('tm.admin.me.deviceHint');

  /**
   * Shows the choice at once and stores it on this device.
   *
   * @param on - Whether the device's zone changes the user's time zone by itself.
   */
  protected toggle(on: boolean): void {
    const write = ++this.#writes;
    this.#clicked.set(on);
    // A refusal shows the stored value again; so does a success, which the stored value now reflects.
    const end = (): void => {
      if (write === this.#writes) {
        this.#clicked.set(null);
      }
    };
    this.#zone.setAuto(on, 'settings').then(end, end);
  }
}

/**
 * The Language & region section's body: the locale fields, saved as each
 * one changes, and the save's status line.
 */
@Component({
  selector: 'tm-me-region',
  imports: [TmAutoTimeZone, TmButton, TmCalendarField, TmCard, TmDigitsField, TmLanguageField, TmRegionField, TmTimeZoneField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'tm-me-region' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      max-inline-size: 36rem;
    }

    .tm-me-region__fields {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    /* The status line keeps its box while empty, so nothing under it moves as the status changes. */
    .tm-me-region__status-line {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-block-size: var(--space-8);
    }

    .tm-me-region__status {
      margin: 0;
      color: var(--text-muted);
      font-size: var(--text-sm);
    }

    .tm-me-region__status--failed {
      color: var(--error);
    }
  `,
  template: `
    <!-- The fields, each saved as it changes; those that write to the tenant lock on a frozen one -->
    <tm-card>
      <div class="tm-me-region__fields">
        <tm-language-field scope="tenant" [value]="value('language')" (valueChange)="change('language', $event)" [disabled]="tenant.frozen()" [error]="error('language')" />
        <tm-calendar-field scope="tenant" [value]="value('calendar')" (valueChange)="change('calendar', $event)" [disabled]="tenant.frozen()" [error]="error('calendar')" />
        <tm-time-zone-field [value]="value('timeZone')" (valueChange)="change('timeZone', $event)" [disabled]="tenant.frozen()" [error]="error('timeZone')" />
        <tm-auto-time-zone />
        <tm-region-field scope="language" [value]="value('region')" (valueChange)="change('region', $event)" [disabled]="tenant.frozen()" [error]="error('region')" />
        <tm-digits-field scope="language" [value]="value('digits')" (valueChange)="change('digits', $event)" [disabled]="tenant.frozen()" [error]="error('digits')" />
      </div>
    </tm-card>

    <!-- The save's status, at a reserved height, with Try again after a failure -->
    <div class="tm-me-region__status-line">
      <p class="tm-me-region__status" role="status" [class.tm-me-region__status--failed]="failed()">{{ status() }}</p>
      @if (failed()) {
        <button tmButton type="button" variant="ghost" size="sm" (click)="retry()">{{ retryText() }}</button>
      }
    </div>
  `,
})
export class TmMeRegion {
  readonly #l10n = inject(TmLocalization);
  readonly #urls = inject(TmUrls);
  readonly #parts = inject(ɵTM_STATE_PARTS);
  readonly #me = inject(TmLaunchCache).docs.me;

  /** The routed tenant's facts. */
  protected readonly tenant = tmMeTenant();

  /** The user's stored preferences in the routed tenant, by member. */
  readonly #stored = computed<ɵTmLocaleStored>(() => {
    const user = this.#me()?.user;
    const stored: Partial<Record<ɵTmLocaleMember, string>> = {};
    for (const member of MEMBERS) {
      const value = user?.[STORED[member]];
      if (value !== undefined) {
        stored[member] = value;
      }
    }
    return stored;
  });

  /**
   * The preferences in effect: the stored ones under the choices the
   * locale write stands behind. The write exists from the first change it
   * saves, which moves the save's state, so reading the state first follows
   * its arrival.
   */
  readonly #effective = computed<ɵTmLocaleStored>(() => {
    this.#l10n.localeSave();
    const tenantId = this.#urls.tenantId();
    const write = this.#parts.localeWrite;
    return write === undefined || tenantId === null ? this.#stored() : write.overlay(tenantId, this.#stored());
  });

  /**
   * The values shown: the preferences in effect, and a change at once, before
   * its write is queued. A change whose files did not load is taken back, so
   * the field says what is in force and the same value can be picked again.
   */
  readonly #shown = linkedSignal<ɵTmLocaleStored>(() => {
    this.#l10n.ɵfailures();
    return this.#effective();
  });

  /** The routed tenant's refused write, which marks its fields, or `null`. */
  readonly #failure = computed<ɵTmLocaleFailure | null>(() => {
    this.#l10n.localeSave();
    const tenantId = this.#urls.tenantId();
    return tenantId === null ? null : (this.#parts.localeWrite?.failure(tenantId) ?? null);
  });

  /**
   * The save's state in the routed tenant: another tenant's refusal or
   * stalled write is not this section's to report, nor its Try again's.
   * Reading the localization's state first follows the write's arrival.
   */
  readonly #state = computed(() => {
    const state = this.#l10n.localeSave();
    const tenantId = this.#urls.tenantId();
    const write = this.#parts.localeWrite;
    return write === undefined || tenantId === null ? state : write.stateOf(tenantId);
  });

  /** Whether the routed tenant's save failed, so the status line offers Try again. */
  protected readonly failed = computed(() => this.#state() === 'failed');

  /** The status line's text. */
  protected readonly status = computed(() => {
    const state = this.#state();
    return state === 'idle' ? '' : this.#l10n.ɵtext(`tm.admin.me.${state}`)();
  });

  /** Try again's label. */
  protected readonly retryText = this.#l10n.ɵtext('tm.errors.retry');

  /** Registers the strings the section reads. */
  constructor() {
    tmRegisterAdminStrings(this.#l10n);
    tmRegisterMeStrings(this.#l10n);
  }

  /**
   * A field's value.
   *
   * @param member - The member.
   * @returns The value, or `null` for the tenant's default.
   */
  protected value(member: ɵTmLocaleMember): string | null {
    return this.#shown()[member] ?? null;
  }

  /**
   * A field's error: the server's message for the member's refused value,
   * while no change has replaced it.
   *
   * @param member - The member.
   * @returns The message, or empty for none.
   */
  protected error(member: ɵTmLocaleMember): string {
    const failure = this.#failure();
    if (failure === null || !Object.hasOwn(failure.members, member)) {
      return '';
    }
    const error = failure.error;
    if (!(error instanceof TmApiError) || error.kind !== 'validation') {
      return '';
    }
    // The paths name the members, camel-cased; a refused reset names `reset`.
    const items = (error.problem?.['errors'] ?? []) as readonly TmProblemError[];
    const reset = failure.members[member] === null;
    const item = items.find((candidate) => {
      const path = typeof candidate['path'] === 'string' ? candidate['path'] : '';
      const name = path.charAt(0).toLowerCase() + path.slice(1);
      return name === member || (reset && name === 'reset');
    });
    return item?.message ?? '';
  }

  /**
   * Applies a field's change and queues its save: the localization applies
   * it in place, and saves it with any other change made within 600 ms.
   *
   * @param member - The member.
   * @param value - The new value, or `null` for the tenant's default.
   */
  protected change(member: ɵTmLocaleMember, value: string | null): void {
    if ((this.#shown()[member] ?? null) === value) {
      return;
    }
    this.#shown.update((shown) => {
      const next: Partial<Record<ɵTmLocaleMember, string>> = { ...shown };
      if (value === null) {
        delete next[member];
      } else {
        next[member] = value;
      }
      return next;
    });
    this.#l10n.setLocale(member === 'digits' ? { digits: value as TmDigitStyle | null } : { [member]: value });
  }

  /** Try again: sends the refused members once more. */
  protected retry(): void {
    this.#parts.localeWrite?.retry();
  }
}
