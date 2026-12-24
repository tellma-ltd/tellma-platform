// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

import { tmPage, type TmPageDeclaration } from '../declarations/tm-page';
import { tmEntity, type TmEntityDeclaration } from '../entity/tm-entity-declaration';
import { ɵtmWithStrings } from '../l10n/tm-with-strings';

// The stored reports' declaration in the implicit core feature (spec 0034
// §2.3). It carries the launcher placement, the results region and the
// report page (the details page's hatch, with the compact header, its own
// Edit and Refresh, and a create landing in the studio) and the studio as
// create mode's hatch; beside it, the studio's edit page. The reports
// page's columns and tabs, Clone as "Save as" and the stock actions with
// the sharing dialogs are its lazy part, in tm-reports-part.ts, which loads
// with the entity metadata, so the first frame carries none of them. The
// pages, the studio and the dialogs load through specifiers the compiler
// does not follow, since @tellma/core/reports, @tellma/core/report-studio
// and @tellma/core/sharing import this entry point.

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

/** A loader of a part of the reports, with the strings it shows. */
const tmReportPart = (pick: (module: TmReportsModule) => Type<unknown>) => (): Promise<Type<unknown>> =>
  ɵtmWithStrings(() => (import('@tellma/core/reports' as string) as Promise<TmReportsModule>).then(pick), 'reports', 'details');

/** A loader of a part of the studio, with the strings it shows, its preview's and its path picker's included. */
const tmStudioPart = (pick: (module: TmReportStudioModule) => Type<unknown>) => (): Promise<Type<unknown>> =>
  ɵtmWithStrings(() => (import('@tellma/core/report-studio' as string) as Promise<TmReportStudioModule>).then(pick), 'studio', 'reports', 'details', 'queryex');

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
  // The results region: the fixed columns, the kinds' icons and the launcher line (spec 0034 §11).
  search: tmReportPart((module) => module.TmReportsPage),
  details: {
    page: tmReportPart((module) => module.TmReportPage),
    // Create mode is the studio, with `?root=` and `?clone=` as its inputs (spec 0034 §12.1).
    create: tmStudioPart((module) => module.TmReportStudio),
    // The studio's Preview shows with Save and Cancel, disabled until the studio's code takes it over.
    createActions: [{ id: 'studio.preview', labelKey: 'tm.studio.preview', icon: 'refresh-cw', order: 30 }],
    // Edit opens the studio; Refresh is the page's own report.refresh; one header row and a band (spec 0034 §10).
    edit: 'page',
    refresh: 'page',
    header: 'compact',
    // A create stays in the studio (spec 0034 §12.1).
    createdUrl: (report, urls) => urls.page(`reports/${String(report['id'])}/studio`),
  },
  // The columns, the tabs, Clone and the actions, which load with the entity metadata.
  lazy: () => import('../declarations/tm-core-entity-parts').then((parts) => parts.tmReportsPart),
});

/**
 * The studio's edit page at `/{t}/reports/{id}/studio`: the stored report in
 * the studio, which a create's first save lands on and the report page's
 * Edit opens.
 */
export const tmReportStudioPage: TmPageDeclaration = tmPage('reports/:id/studio', {
  component: tmStudioPart((module) => module.TmReportStudioPage),
  titleKey: 'tm.studio.title',
  // The first frame's route kind (spec 0024 §2.4).
  kind: 'studio',
});
