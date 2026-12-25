// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { inject, signal } from '@angular/core';
import { ɵTmClientMetadataStore, type TmJson, type TmJsonObject } from '@tellma/core';
import { type TmSettingsModel, tmSettingsSource, ɵTmSettingsPageState, ɵtmSettingsRecord } from '@tellma/core/admin';

import { type TmFakeDetails, tmFakeDetails } from './tm-fake-details';

// A settings context for a settings tab's unit test (spec 0032 §7.5): the
// real record state over the real settings source, so the form follows the
// source's read-only rules, with every key at its default unless the test
// says otherwise, and the settings page's own state, so `injectTmSettings`
// reads it. No route, no read and no write.

/** The editor's view a fake settings context starts from, as `settings/details` returns it. */
export interface TmFakeSettingsDetailsView {
  /** The typed row; a tenant with English, the Gregorian calendar and Riyadh's zone when omitted. */
  readonly general?: TmJsonObject | null;
  /** The values, by key, over every non-secret key's default. */
  readonly values?: Readonly<Record<string, TmJson>>;
  /** The keys with a stored row; none when omitted. */
  readonly setKeys?: readonly string[];
  /** Each stored row's stamp, by key; none when omitted. */
  readonly entryStamps?: Readonly<Record<string, string>>;
  /** The rows the reference keys point at, by entity name; none when omitted. */
  readonly related?: Readonly<Record<string, readonly TmJsonObject[]>>;
}

/** How a fake settings context starts. */
export interface TmFakeSettingsDetailsOptions {
  /** The editor's view the record lands with. */
  readonly details?: TmFakeSettingsDetailsView;
  /** The mode on entry: `view` by default. */
  readonly mode?: 'view' | 'edit';
  /** The selected tab's category; the first readable one when omitted. */
  readonly category?: string;
}

/** The typed row a fake settings context starts with. */
const GENERAL: TmJsonObject = {
  id: 1,
  tenantId: 17,
  name1: 'Acme Trading',
  name2: null,
  name3: null,
  primaryLanguage: 'en',
  secondaryLanguage: null,
  tertiaryLanguage: null,
  primaryCalendar: 'gc',
  secondaryCalendar: null,
  timeZone: 'Asia/Riyadh',
  region: null,
  digits: null,
  createdAt: '2026-10-01T08:00:00.0000000+00:00',
  createdById: 1,
  modifiedAt: '2026-10-01T08:00:00.0000000+00:00',
  modifiedById: 1,
};

/**
 * A settings context for a settings tab's unit test, without a page: the
 * record's form follows the settings source's rules, the commands act at
 * once and are recorded, and `injectTmSettings` reads the page's state.
 * Call it in an injection context whose entity registry has loaded, such
 * as `TestBed.runInInjectionContext`, and provide its providers to the
 * component under test.
 *
 * @param options - The editor's view, the mode and the selected category.
 * @returns The context, with its providers.
 *
 * @example
 * ```ts
 * const details = TestBed.runInInjectionContext(() =>
 *   tmFakeSettingsDetails({ details: { values: { 'acme.invoicing.prefix': 'SI-' } }, mode: 'edit' }),
 * );
 * TestBed.configureTestingModule({ providers: details.providers });
 * const fixture = TestBed.createComponent(InvoicingTab);
 * ```
 */
export function tmFakeSettingsDetails(options: TmFakeSettingsDetailsOptions = {}): TmFakeDetails<TmSettingsModel> {
  const category = signal(options.category);
  const view = options.details ?? {};

  // --- Every non-secret key at its default, under the test's values ---
  const keys = inject(ɵTmClientMetadataStore).current()?.settingKeys ?? [];
  const defaults = Object.fromEntries(keys.filter((key) => key.visibility !== 'Secret').map((key) => [key.name, key.defaultJson]));
  const record = ɵtmSettingsRecord({
    general: view.general === undefined ? GENERAL : view.general,
    values: { ...defaults, ...view.values },
    setKeys: view.setKeys ?? [],
    entryStamps: view.entryStamps ?? {},
    related: view.related ?? {},
  });

  // --- The real record state over the real source, and the page's state on the selected category ---
  const fake = tmFakeDetails<TmSettingsModel>({ entity: 'core.Settings', record, mode: options.mode ?? 'view', source: tmSettingsSource(category) });
  fake.providers.push({
    provide: ɵTmSettingsPageState,
    useFactory: () => {
      const state = new ɵTmSettingsPageState();
      state.follow(category);
      return state;
    },
  });
  return fake;
}
