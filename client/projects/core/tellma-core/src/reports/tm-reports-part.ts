// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { tmShareDialog, tmTransferDialog } from '../sharing/tm-sharing-dialogs';

// The lazy part of the stored reports' declaration (spec 0034 §2.3): the
// reports page's columns and tabs, Clone as "Save as" and the stock actions
// with the sharing dialogs. The entity registry loads it with the entity
// metadata, through the core feature's one module of lazy parts, so the
// first frame carries only the launcher entry, the results region and the
// report page.

/**
 * The stored reports' lazy part: the All, Mine and Shared with me tabs,
 * Clone as "Save as" (a copy with no code, based on its source), and the
 * stock actions, of which only Change owner shows on its own.
 */
export const tmReportsPart: TmEntityDeclaration = tmEntity('core.Report', {
  columns: ['Title', 'Kind', 'Root', 'Owner', 'ModifiedAt'],
  orderBy: 'Title',
  tabs: [
    { key: 'all', labelKey: 'Core_Report_Tab_All' },
    { key: 'mine', labelKey: 'Core_Report_Tab_Mine', queryex: 'OwnerId = me()' },
    // The reports shared with the viewer, by the stack's named query (spec 0033 §5.5).
    { key: 'shared', labelKey: 'Core_Report_Tab_Shared', named: 'shared-with-me' },
  ],
  // Clone is "Save as": the copy keeps no code and remembers its source.
  clone: (copy, source) => ({ ...copy, code: null, basedOnId: source['id'] }),
  actions: [
    // The report page's Share opens it; the share dialog also covers publishing.
    { name: 'share', visible: () => false, bulk: false, dialog: tmShareDialog() },
    { name: 'publish', visible: () => false, bulk: false },
    { name: 'transfer', dialog: tmTransferDialog() },
  ],
});
