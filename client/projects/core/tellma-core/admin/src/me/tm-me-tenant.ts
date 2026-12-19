// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { computed, inject, type Signal } from '@angular/core';
import { TmLaunchCache, TmLocalization } from '@tellma/core';

// What every My settings section reads of the routed tenant (spec 0032
// §8.1): its name in the content language, whether the user belongs to
// other tenants, so a tenant-scoped section says it applies here only, and
// whether the tenant is frozen, which disables every control that writes
// to it under an info alert. A read-only tenant refuses Profile's save
// alone, which Profile's source says itself.

/** The routed tenant, as the My settings sections read it. Internal. */
export interface TmMeTenant {
  /** The tenant's name in the content language. */
  readonly name: Signal<string>;
  /** Whether the user is a member of more than one tenant, so a tenant-scoped section names this one. */
  readonly scoped: Signal<boolean>;
  /** Whether the tenant is under maintenance, so nothing that writes to it may change. */
  readonly frozen: Signal<boolean>;
  /** "Applies in {tenant} only.", for a section the tenant keeps. */
  readonly scope: Signal<string>;
  /** The frozen tenant's notice. */
  readonly frozenText: Signal<string>;
}

/**
 * The routed tenant, as the My settings sections read it. Call it in an
 * injection context once the hub's strings are registered. Internal.
 *
 * @returns The tenant's facts.
 */
export function tmMeTenant(): TmMeTenant {
  const launch = inject(TmLaunchCache);
  const l10n = inject(TmLocalization);
  const name = computed(() => {
    const names = launch.docs.settings()?.names ?? [];
    return names[l10n.contentSlot() - 1] ?? names[0] ?? '';
  });
  return {
    name,
    scoped: computed(() => (launch.tenants()?.length ?? 0) > 1),
    frozen: computed(() => launch.docs.tenant()?.state === 'Frozen'),
    scope: computed(() => l10n.ɵtext('tm.admin.me.scope', { tenant: name() })()),
    frozenText: computed(() => l10n.ɵtext('tm.admin.me.frozen', { tenant: name() })()),
  };
}
