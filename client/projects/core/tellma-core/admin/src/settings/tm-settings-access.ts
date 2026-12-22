// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, type Signal } from '@angular/core';
import { ɵTmClientMetadataStore, TmLaunchCache, TmPermissions, type TmSettingCategoryMetadata, type TmSettingKeyMetadata } from '@tellma/core';

// Who may see and change which settings (spec 0032 §7.1): a category is a
// tab when the user may read it, as the navigation shows Settings, and its keys
// take input when the user may save it and the tenant admits writes. The
// typed row belongs to the General category, whose securable is the only
// sensitive one. The keys and categories come from the Core chunk, which
// the app holds before any page renders, so the nav needs no request.

/** The General category's name. */
export const TM_SETTINGS_GENERAL = 'general';

/** The General category's securable resource, which also gates the typed row. */
export const TM_SETTINGS_GENERAL_RESOURCE = 'core.Settings.General';

/** What the settings page knows of the categories and keys, and of the user's grants on them. */
export interface TmSettingsAccess {
  /** Every category, in the nav's order. */
  readonly all: Signal<readonly TmSettingCategoryMetadata[]>;
  /** The categories the user may read, in the nav's order. */
  readonly readable: Signal<readonly TmSettingCategoryMetadata[]>;
  /** Every key, by name, in registry order. */
  readonly keys: Signal<ReadonlyMap<string, TmSettingKeyMetadata>>;
  /** The keys of the categories the user may read, by name, in registry order. */
  readonly readableKeys: Signal<ReadonlyMap<string, TmSettingKeyMetadata>>;
  /** Whether the tenant's state admits a settings save: neither read-only nor frozen. */
  readonly writable: Signal<boolean>;
  /**
   * Whether the user may save a category: its `Save` grant, on a tenant that admits writes.
   *
   * @param category - The category's name.
   * @returns Whether the user may.
   */
  savable(category: string): Signal<boolean>;
}

/**
 * The settings page's view of the categories and keys and the user's grants
 * on them. Call it in an injection context.
 *
 * @returns The access.
 */
export function tmSettingsAccess(): TmSettingsAccess {
  const metadata = inject(ɵTmClientMetadataStore);
  const permissions = inject(TmPermissions);
  const tenant = inject(TmLaunchCache).docs.tenant;

  // The categories in the order the metadata states, which the server numbers from General.
  const all = computed(() => [...(metadata.current()?.settingCategories ?? [])].sort((a, b) => a.order - b.order));
  const readable = computed(() => all().filter((category) => permissions.can(category.resource, 'Read')()));
  const keys = computed(() => new Map((metadata.current()?.settingKeys ?? []).map((key) => [key.name, key])));
  const readableKeys = computed(() => {
    const names = new Set(readable().map((category) => category.name));
    return new Map([...keys()].filter(([, key]) => names.has(key.category)));
  });
  const writable = computed(() => {
    const state = tenant()?.state;
    return state !== 'ReadOnly' && state !== 'Frozen';
  });

  // --- One answer per category, kept ---
  const answers = new Map<string, Signal<boolean>>();
  const savable = (category: string): Signal<boolean> => {
    let answer = answers.get(category);
    if (answer === undefined) {
      answer = computed(() => {
        const resource = all().find((candidate) => candidate.name === category)?.resource;
        return writable() && resource !== undefined && permissions.can(resource, 'Save')();
      });
      answers.set(category, answer);
    }
    return answer;
  };
  return { all, readable, keys, readableKeys, writable, savable };
}
