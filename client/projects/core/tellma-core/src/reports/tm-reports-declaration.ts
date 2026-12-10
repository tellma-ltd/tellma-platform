// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';

// The stored reports' declaration in the implicit core feature (spec 0034
// §2.3). It carries the launcher placement, the reports page's columns and
// tabs, Clone as "Save as", and the stock actions the reports page lists.
// A feature's tmEntity member has no lazy form, so every member here weighs
// on the first frame: the page hatches and the sharing dialogs join as their
// entry points land, each loaded through a specifier the compiler does not
// follow.

/**
 * The stored reports: the reports page under Analysis, its All, Mine and
 * Shared with me tabs, Clone as "Save as" (a copy with no code, based on
 * its source), and the stock actions, of which only Change owner shows on
 * its own; sharing and publishing go through the report page's Share.
 */
export const tmReports: TmEntityDeclaration = tmEntity('core.Report', {
  section: 'analysis',
  order: 10,
  icon: 'chart-column',
  synonymsKey: 'Core_Report_Synonyms',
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
    { name: 'share', visible: () => false, bulk: false },
    { name: 'publish', visible: () => false, bulk: false },
    { name: 'transfer' },
  ],
});
