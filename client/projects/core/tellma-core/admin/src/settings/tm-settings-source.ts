// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, linkedSignal, type Signal, signal, untracked, type WritableSignal } from '@angular/core';
import { readonly, type SchemaPath, type SchemaPathTree } from '@angular/forms/signals';
import {
  TmApi,
  TmCacheRefresher,
  TmClientStore,
  type TmJson,
  type TmJsonObject,
  type TmSecurableRef,
  type TmTenantSettingsForClient,
  TmUrls,
} from '@tellma/core';
import type { TmDetailsRecord, TmDetailsSource, ɵTmDetailsRecordState } from '@tellma/core/details';
import { TmDrafts } from '@tellma/core/drafts';

import { TM_SETTINGS_GENERAL, TM_SETTINGS_GENERAL_RESOURCE, tmSettingsAccess } from './tm-settings-access';
import {
  TM_SETTINGS_TYPED_MEMBERS,
  tmSettingsChanges,
  tmSettingsErrorSegments,
  type TmSettingsModel,
  tmSettingsPatch,
  tmSettingsProblems,
} from './tm-settings-diff';

// The settings page's source (spec 0032 §7.2): it reads `settings/details`
// as one record, the typed row with every readable value under `entries`
// and each stored row's stamp under `entryStamps`, and writes §7.6's patch
// to `settings/save`. The save's client view is adopted under its own tag
// (§7.7), so this tab shows it at once and its response header syncs
// nothing; `changes` follows the stored settings document, except the copies
// this page's saves adopted, so a view-mode page re-reads when another tab
// or browser saves. Members the user may not save are read-only in edit
// mode, and the typed row's members need the General category's Save.

/** `settings/details`' answer: the typed row, the values, the stored keys, their stamps and the related rows. */
export interface TmSettingsDetailsWire {
  /** The typed row, when the user may read the General category. */
  readonly general: TmJsonObject | null;
  /** Every non-secret value of the readable categories, by key. */
  readonly values: Readonly<Record<string, TmJson>>;
  /** The keys a row is stored for, secrets included. */
  readonly setKeys: readonly string[];
  /** Each stored row's stamp, by key. */
  readonly entryStamps: Readonly<Record<string, string>>;
  /** The rows the reference keys point at, by entity name. */
  readonly related: Readonly<Record<string, readonly TmJsonObject[]>>;
}

/** `settings/save`'s answer: the editor's view again, the client view, and the tag it is stored under. */
interface TmSettingsSaveWire {
  /** The editor's view after the save. */
  readonly details: TmSettingsDetailsWire;
  /** The tenant's settings as every client reads them. */
  readonly client: TmTenantSettingsForClient;
  /** The settings tag the save moved to, which the response header also carries. */
  readonly settingsTag: string;
}

/** A settings source's record, whose working copy and base the step-up notice compares. */
const RECORDS = new WeakMap<TmDetailsSource<TmSettingsModel>, WritableSignal<ɵTmDetailsRecordState<TmSettingsModel> | null>>();

/**
 * Hands a settings source the record its page shows, so its step-up notice
 * follows the working copy. Internal: the settings layout calls it.
 *
 * @param source - The source.
 * @param record - The record, or `null` once the layout leaves.
 */
export function ɵtmAttachSettingsRecord(source: TmDetailsSource<TmSettingsModel>, record: ɵTmDetailsRecordState<TmSettingsModel> | null): void {
  RECORDS.get(source)?.set(record);
}

/**
 * The settings record of an editor view: the typed row and the values in
 * one working copy, with the stored rows' stamps; the stored keys and the
 * stamps again as extras. Internal: the source and the testing fakes map
 * the view with it.
 *
 * @param details - The editor's view.
 * @returns The record.
 */
export function ɵtmSettingsRecord(details: TmSettingsDetailsWire): TmDetailsRecord<TmSettingsModel> {
  return {
    entity: { ...(details.general ?? {}), entries: details.values ?? {}, entryStamps: details.entryStamps ?? {} },
    related: details.related ?? {},
    extras: { setKeys: [...(details.setKeys ?? [])], entryStamps: { ...(details.entryStamps ?? {}) } },
  };
}

/**
 * The settings page's details source: it reads `settings/details` and
 * writes the working copy's changes to `settings/save` as one patch with a
 * stamp per entry, adopting the save's client view under its tag. Edit
 * follows any readable category's Save on a tenant that admits writes; the
 * members of a category the user may not save stay read-only. Call it in
 * an injection context.
 *
 * @param category - The selected tab, `undefined` before one is chosen.
 * @returns The source.
 *
 * @example
 * ```ts
 * readonly category = input<string>();
 * protected readonly source = tmSettingsSource(this.category);
 * ```
 */
export function tmSettingsSource(category: Signal<string | undefined>): TmDetailsSource<TmSettingsModel> {
  const api = inject(TmApi);
  const drafts = inject(TmDrafts);
  const urls = inject(TmUrls);
  const refresher = inject(TmCacheRefresher);
  const store = inject(TmClientStore);
  const access = tmSettingsAccess();
  const record = signal<ɵTmDetailsRecordState<TmSettingsModel> | null>(null);
  const generalSavable = access.savable(TM_SETTINGS_GENERAL);

  // --- The tags this page's saves adopted, which `changes` passes over ---
  const adopted = new Set<string>();
  const stored = computed(() => {
    const partition = refresher.ɵpartition();
    return partition === null ? null : (store.doc<TmTenantSettingsForClient>(partition, 'settings')()?.tag ?? null);
  });
  const changes = linkedSignal<string | null, string | null>({
    source: stored,
    computation: (tag, previous) => (tag !== null && adopted.has(tag) && previous !== undefined ? previous.value : tag),
  });

  // --- Whether the working copy changes the typed row or a General entry: a save then needs a recent sign-in ---
  const saveSecurable = computed<TmSecurableRef | null>(() => {
    const current = record();
    const base = current?.base();
    if (current === null || base === null || base === undefined) {
      return null;
    }
    const keys = access.readableKeys();
    const changed = tmSettingsChanges(current.model(), base, keys);
    const general = changed.typed.length > 0 || changed.entries.some((name) => keys.get(name)?.category === TM_SETTINGS_GENERAL);
    return general ? [TM_SETTINGS_GENERAL_RESOURCE, 'Save'] : null;
  });

  const source: TmDetailsSource<TmSettingsModel> = {
    kind: 'settings',
    entity: 'core.Settings',
    id: signal(1).asReadonly(),
    titleKey: 'tm.admin.settings.title',
    // The routed tenant's draft of its settings; none outside a tenant.
    draftKey: computed(() => {
      const tenantId = urls.tenantId();
      return tenantId === null ? null : drafts.key(tenantId, 'core.Settings', 1);
    }),
    read: (abort) => api.read<TmSettingsDetailsWire>('settings/details', {}, { signal: abort }).then(ɵtmSettingsRecord),
    write: async ({ model, base, concurrency }) => {
      const body = tmSettingsPatch({ model, base: base ?? model, keys: untracked(access.readableKeys), concurrency });
      const tenantId = untracked(urls.tenantId);
      // A sync the save's own hub event starts waits for its result.
      const end = tenantId === null ? () => undefined : refresher.ɵwriting(tenantId);
      try {
        const result = await api.write<TmSettingsSaveWire>('settings/save', body);
        if (tenantId !== null) {
          // Spec 0032 §7.7: this tab shows the save's client view at once, under the tag the response header carries.
          adopted.add(result.settingsTag);
          refresher.adopt(tenantId, { settings: { data: result.client, tag: result.settingsTag } });
        }
        return ɵtmSettingsRecord(result.details);
      } finally {
        end();
      }
    },
    writeRoute: 'settings/save',
    can: {
      edit: computed(() => access.readable().some((candidate) => access.savable(candidate.name)())),
      create: signal(false).asReadonly(),
      delete: signal(false).asReadonly(),
      activate: signal(false).asReadonly(),
    },
    validate: (model) => tmSettingsProblems(model, untracked(access.readableKeys)),
    saveSecurable,
    editSecurable: [TM_SETTINGS_GENERAL_RESOURCE, 'Save'],
    category: computed(() => category() ?? access.readable()[0]?.name ?? TM_SETTINGS_GENERAL),
    errorSegments: tmSettingsErrorSegments,
    looseMembers: ['entries', 'entryStamps'],
    schema: (path: SchemaPathTree<TmSettingsModel>) => {
      const paths = path as unknown as Readonly<Record<string, SchemaPath<unknown>>>;
      // --- The typed row's members take input only with the General category's Save ---
      for (const member of TM_SETTINGS_TYPED_MEMBERS) {
        readonly(paths[member]!, () => !generalSavable());
      }
      // --- Each key takes input only with its own category's Save ---
      const entries = paths['entries'] as unknown as Readonly<Record<string, SchemaPath<unknown>>>;
      for (const key of untracked(access.keys).values()) {
        readonly(entries[key.name]!, () => !access.savable(key.category)());
      }
    },
    changes,
  };
  RECORDS.set(source, record);
  return source;
}
