/**
 * Public API Surface of @tellma/core/search — an entity's search page, the
 * advanced search a picker opens and the drill-through list, all one host
 * loaded with the route. The host resolves the query state from the URL,
 * reads the rows, and shows them in a grid under the page's toolbar, with
 * each state of the read in their place. A declaration's custom cell
 * extends `TmSearchCell`; its search component and its page actions reach
 * the page through `injectTmSearch()`. The query model (the query state's
 * sources, its canonical URL, how a change reaches history and the
 * preferences, and the rows request) is internal to the entry point, and so
 * are the page's view parts (the field and its keys, the region's states, a
 * refused query's diagnostics).
 *
 * @packageDocumentation
 */

// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

// The host the route renders, and the loader of the entity picker's advanced search page, which loads in a chunk of
// its own: the page is exported as a type alone, so the route's chunk carries none of it.
export { TmSearchHost, ɵtmSearchPickerPage } from './src/tm-search-host';
export type { TmSearchPickerPage } from './src/tm-search-picker-page';

// What the host's parts extend and inject.
export { TmSearchCell } from './src/tm-search-cell';
export { injectTmSearch } from './src/tm-search-context';
