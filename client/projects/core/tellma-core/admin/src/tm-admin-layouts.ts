// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { Type } from '@angular/core';

// The stock admin pages' details layouts that load in a chunk of their own
// (spec 0032 §11): the Exports and Imports pages', which only their own
// records' pages show. The core feature's declarations load them through
// this table when such a page first opens, so the admin entry point, which
// every admin page loads, carries neither.

/** The loaders of the stock admin pages' layouts that load on their own. */
export interface TmAdminLayouts {
  /** Loads the export page's layout. */
  readonly export: () => Promise<Type<unknown>>;
  /** Loads the import page's layout, which follows the import's job. */
  readonly import: () => Promise<Type<unknown>>;
}

/** The stock admin pages' layouts that load on their own, by page. */
export const TM_ADMIN_LAYOUTS: TmAdminLayouts = {
  export: () => import('./transfers/tm-export-details').then((m) => m.TmExportDetails),
  import: () => import('./transfers/tm-import-details').then((m) => m.TmImportDetails),
};
