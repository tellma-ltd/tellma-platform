// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { tmShareDialog, tmTransferDialog } from '../sharing/tm-sharing-dialogs';

// The stored dashboards' declaration in the implicit core feature (spec 0035
// §12.1, §14). It carries the launcher placement, the dashboards page's
// columns, tabs and their empty states, the dashboard page (the details
// page's hatch, under the compact header, with its own Refresh), the reports
// its `view` extra embeds, Clone as "Save as", and the stock actions with the
// sharing dialogs. A feature's tmEntity member has no lazy form, so every
// member here weighs on the first frame: the page loads through a specifier
// the compiler does not follow, since @tellma/core/dashboards imports this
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
  columns: ['Title', 'Owner', 'RefreshMinutes', 'ModifiedAt'],
  orderBy: 'Title',
  tabs: [
    // Server keys, as the reports page's tabs: their copy is in no bundle.
    { key: 'all', labelKey: 'Core_Dashboard_Tab_All', emptyKey: 'Core_Dashboard_Empty_All' },
    { key: 'mine', labelKey: 'Core_Dashboard_Tab_Mine', queryex: 'OwnerId = me()', emptyKey: 'Core_Dashboard_Empty_Mine' },
    // The dashboards shared with the viewer, by the stack's named query (spec 0033 §5.5).
    { key: 'shared', labelKey: 'Core_Dashboard_Tab_Shared', named: 'shared-with-me', emptyKey: 'Core_Dashboard_Empty_Shared' },
  ],
  details: {
    page: () => (import('@tellma/core/dashboards' as string) as Promise<TmDashboardsModule>).then((module) => module.tmDashboardPage()),
    // Refresh is the page's own dashboard.refresh; one header row and a band (spec 0035 §12.2).
    refresh: 'page',
    header: 'compact',
  },
  // The `view` extra embeds each stored report's title and parameters: a report's write makes a remembered dashboard read again.
  embeds: ['core.Report'],
  // Clone is "Save as": the copy keeps no code and remembers its source.
  clone: (copy, source) => ({ ...copy, code: null, basedOnId: source['id'] }),
  actions: [
    // The dashboard page's Share opens it; the share dialog also covers publishing.
    { name: 'share', visible: () => false, bulk: false, dialog: tmShareDialog() },
    { name: 'publish', visible: () => false, bulk: false },
    { name: 'transfer', dialog: tmTransferDialog() },
  ],
});
