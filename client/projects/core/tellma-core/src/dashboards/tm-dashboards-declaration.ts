// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The stored dashboards' declaration in the implicit core feature (spec 0035
// §12.1, §14). It carries the launcher placement and the dashboard page
// (the details page's hatch, under the compact header, with its own
// Refresh). The dashboards page's columns, tabs and their empty states, the
// reports its `view` extra embeds, Clone as "Save as", and the stock
// actions with the sharing dialogs are its lazy part, in
// tm-dashboards-part.ts, which loads with the entity metadata, so the first
// frame carries none of them. The page loads through a specifier the
// compiler does not follow, since @tellma/core/dashboards imports this
// entry point.

/** What `@tellma/core/dashboards` holds for the declaration. */
interface TmDashboardsModule {
  /** Loads the dashboard page's chunk. */
  tmDashboardPage(): Promise<Type<unknown>>;
}

/**
 * The stored dashboards: the dashboards page under Analysis, with its All,
 * Mine and Shared with me tabs, the dashboard page in view, edit and create
 * modes, read again on a return after a write to a report it shows, Clone
 * as "Save as" (a copy with no code, based on its source), and
 * the stock actions, of which only Change owner shows on its own; sharing
 * and publishing go through the dashboard page's Share, which opens the
 * share dialog.
 */
export const tmDashboards: TmEntityDeclaration = tmEntity('core.Dashboard', {
  section: 'analysis',
  order: 20,
  icon: 'layout-dashboard',
  synonymsKey: 'Core_Dashboard_Synonyms',
  details: {
    page: () =>
      ɵtmWithStrings(
        () => (import('@tellma/core/dashboards' as string) as Promise<TmDashboardsModule>).then((module) => module.tmDashboardPage()),
        'dashboards',
        'details',
      ),
    // Refresh is the page's own dashboard.refresh; one header row and a band (spec 0035 §12.2).
    refresh: 'page',
    header: 'compact',
  },
  // The columns, the tabs, the embeds, Clone and the actions, which load with the entity metadata.
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmDashboardsPart),
});
