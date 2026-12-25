/**
 * Public API Surface of @tellma/core/import-result — what an import came
 * to: a completed import's counts and warnings, or a refused or failed
 * import's errors with Copy errors, and the rows an import saved before it
 * stopped. The search page's import dialog shows it as its last step; it
 * reads a background import's stored result too, for the admin pages. It is
 * an entry point of its own so that the search page and the admin pages can
 * share it with neither carrying the other: it loads with whichever imports
 * it first.
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The import result view.
export { ɵtmImportColumn, ɵtmImportItems, ɵtmImportMessages } from './src/tm-import-errors';
export { TmImportResultView } from './src/tm-import-result-view';
