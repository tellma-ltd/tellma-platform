// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmPage, type TmPageDeclaration } from '../declarations/tm-page';
import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { tmShareDialog, tmTransferDialog } from '../sharing/tm-sharing-dialogs';

// The stored reports' declaration in the implicit core feature (spec 0034
// §2.3). It carries the launcher placement, the reports page's columns and
// tabs, its results region and the report page (the details page's hatch,
// with the compact header, its own Edit and Refresh, and a create landing
// in the studio), the studio as create mode's hatch, Clone as "Save as", and
// the stock actions with the sharing dialogs; beside it, the studio's edit
// page. A feature's tmEntity member has no lazy form, so every member here
// weighs on the first frame: the pages, the studio and the dialogs load
// through specifiers the compiler does not follow, since
// @tellma/core/reports, @tellma/core/report-studio and @tellma/core/sharing
// import this entry point.

/** What `@tellma/core/reports` holds for the declaration. */
interface TmReportsModule {
  /** The reports page's results region. */
  readonly TmReportsPage: Type<unknown>;
  /** The report page. */
  readonly TmReportPage: Type<unknown>;
}

/** What `@tellma/core/report-studio` holds for the declarations. */
interface TmReportStudioModule {
  /** The studio: create mode's hatch, and the edit page's layout. */
  readonly TmReportStudio: Type<unknown>;
  /** The studio's edit page. */
  readonly TmReportStudioPage: Type<unknown>;
}

/**
 * The stored reports: the reports page under Analysis, its All, Mine and
 * Shared with me tabs over the reports page's own results, the report page
 * with its parameters, output and action bar, Clone as "Save as" (a copy
 * with no code, based on its source), and the stock actions, of which only
 * Change owner shows on its own; sharing and publishing go through the
 * report page's Share, which opens the share dialog. A new report is built
 * in the studio.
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
  // The results region: the fixed columns, the kinds' icons and the launcher line (spec 0034 §11).
  search: () => (import('@tellma/core/reports' as string) as Promise<TmReportsModule>).then((module) => module.TmReportsPage),
  details: {
    page: () => (import('@tellma/core/reports' as string) as Promise<TmReportsModule>).then((module) => module.TmReportPage),
    // Create mode is the studio, with `?root=` and `?clone=` as its inputs (spec 0034 §12.1).
    create: () => (import('@tellma/core/report-studio' as string) as Promise<TmReportStudioModule>).then((module) => module.TmReportStudio),
    // Edit opens the studio; Refresh is the page's own report.refresh; one header row and a band (spec 0034 §10).
    edit: 'page',
    refresh: 'page',
    header: 'compact',
    // A create stays in the studio (spec 0034 §12.1).
    createdUrl: (report, urls) => urls.page(`reports/${String(report['id'])}/studio`),
  },
  // Clone is "Save as": the copy keeps no code and remembers its source.
  clone: (copy, source) => ({ ...copy, code: null, basedOnId: source['id'] }),
  actions: [
    // The report page's Share opens it; the share dialog also covers publishing.
    { name: 'share', visible: () => false, bulk: false, dialog: tmShareDialog() },
    { name: 'publish', visible: () => false, bulk: false },
    { name: 'transfer', dialog: tmTransferDialog() },
  ],
});

/**
 * The studio's edit page at `/{t}/reports/{id}/studio`: the stored report in
 * the studio, which a create's first save lands on and the report page's
 * Edit opens.
 */
export const tmReportStudioPage: TmPageDeclaration = tmPage('reports/:id/studio', {
  component: () => (import('@tellma/core/report-studio' as string) as Promise<TmReportStudioModule>).then((module) => module.TmReportStudioPage),
  titleKey: 'tm.studio.title',
  // The first frame's route kind (spec 0024 §2.4).
  kind: 'studio',
});
