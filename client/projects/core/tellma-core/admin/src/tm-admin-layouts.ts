// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

// The stock admin pages' parts that load in a chunk of their own (spec 0032
// §9 to §11): the Schedules, Outgoing emails, Exports and Imports pages'
// details layouts, which only their own records' pages show, and the
// schedules' Job cell, which only their search page shows. The core
// feature's declarations load them through this table when such a page
// first opens, so the admin entry point, which every admin page loads,
// carries none of them.

/** The loaders of the stock admin pages' parts that load on their own. */
export interface TmAdminLayouts {
  /** Loads the schedule page's layout. */
  readonly schedule: () => Promise<Type<unknown>>;
  /** Loads the schedules' Job cell, the handler's label. */
  readonly jobHandlerCell: () => Promise<Type<unknown>>;
  /** Loads the outgoing email page's layout, with its body viewer. */
  readonly outgoingEmail: () => Promise<Type<unknown>>;
  /** Loads the export page's layout. */
  readonly export: () => Promise<Type<unknown>>;
  /** Loads the import page's layout, which follows the import's job. */
  readonly import: () => Promise<Type<unknown>>;
}

/** The stock admin pages' parts that load on their own, by part. */
export const TM_ADMIN_LAYOUTS: TmAdminLayouts = {
  schedule: () => import('./schedules/tm-schedule-details').then((m) => m.TmScheduleDetails),
  jobHandlerCell: () => import('./schedules/tm-job-handler').then((m) => m.ɵTmJobHandlerCell),
  outgoingEmail: () => import('./emails/tm-outgoing-email-details').then((m) => m.TmOutgoingEmailDetails),
  export: () => import('./transfers/tm-export-details').then((m) => m.TmExportDetails),
  import: () => import('./transfers/tm-import-details').then((m) => m.TmImportDetails),
};
