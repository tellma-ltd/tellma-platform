// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { tmShareDialog, tmTransferDialog } from '../sharing/tm-sharing-dialogs';

// The lazy part of the stored dashboards' declaration (spec 0035 §12.1,
// §14): the dashboards page's columns, tabs and their empty states, the
// reports the `view` extra embeds, Clone as "Save as" and the stock actions
// with the sharing dialogs. The entity registry loads it with the entity
// metadata, through the core feature's one module of lazy parts, so the
// first frame carries only the launcher entry and the dashboard page.

/**
 * The stored dashboards' lazy part: the All, Mine and Shared with me tabs,
 * a dashboard read again on a return after a write to a report it shows,
 * Clone as "Save as" (a copy with no code, based on its source), and the
 * stock actions, of which only Change owner shows on its own.
 */
export const tmDashboardsPart: TmEntityDeclaration = tmEntity('core.Dashboard', {
  columns: ['Title', 'Owner', 'RefreshMinutes', 'ModifiedAt'],
  orderBy: 'Title',
  tabs: [
    // Server keys, as the reports page's tabs: their copy is in no bundle.
    { key: 'all', labelKey: 'Core_Dashboard_Tab_All', emptyKey: 'Core_Dashboard_Empty_All' },
    { key: 'mine', labelKey: 'Core_Dashboard_Tab_Mine', queryex: 'OwnerId = me()', emptyKey: 'Core_Dashboard_Empty_Mine' },
    // The dashboards shared with the viewer, by the stack's named query (spec 0033 §5.5).
    { key: 'shared', labelKey: 'Core_Dashboard_Tab_Shared', named: 'shared-with-me', emptyKey: 'Core_Dashboard_Empty_Shared' },
  ],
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
