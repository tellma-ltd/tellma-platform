// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmStringsFeature } from '../app/tm-app-config';

// The loads of the features' code (spec 0024 §7.3): each import() that leads
// into a feature names the features whose strings its views show, and settles
// only once their tables are in too, so no view of theirs ever renders a text
// that is not loaded. The declarations hold these imports in plain functions
// with no injector, so the app's localization service gives its loader to
// this module, which a page has once.

/** Starts loading features' strings; `null` when there is nothing to wait for. */
export type TmStringsLoader = (features: readonly TmStringsFeature[]) => Promise<unknown> | null;

/** The running app's loader, or `null` while no app runs. */
let loader: TmStringsLoader | null = null;

/**
 * Makes a localization service the one that loads features' strings.
 *
 * @param next - The service's loader.
 * @returns Takes the loader away again, unless a later app's has replaced it.
 */
export function tmUseStringsLoader(next: TmStringsLoader): () => void {
  loader = next;
  return () => {
    if (loader === next) {
      loader = null;
    }
  };
}

/**
 * Loads code and, in parallel, the strings that the platform features it
 * shows need in the active language, so that its views first render with
 * their texts. Wrap with it the `import()` of a page, a layout or a widget
 * that shows components of a feature other than the one that opens it, such as a
 * details layout with a report on it. A details layout need not name
 * `details`, whose page names it, nor an administration page's part `admin`.
 * Where the active language loads whole, as English does, it is the import
 * alone.
 *
 * @typeParam T - What the code's load settles with.
 * @param code - The code's `import()`.
 * @param features - The features whose components the code's views show. Those a feature is built from come with it.
 * @returns What the code's load settled with, once both are in. It rejects when either fails, as for a lost chunk.
 *
 * @example
 * ```ts
 * tmEntity('acme.Customer', {
 *   details: () => tmWithStrings(() => import('./customer-details'), 'reports'), // the layout shows <tm-report-host>
 * });
 * ```
 */
export function tmWithStrings<T>(code: () => Promise<T>, ...features: readonly TmStringsFeature[]): Promise<T> {
  const strings = loader?.(features);
  return strings ? Promise.all([code(), strings]).then(([loaded]) => loaded) : code();
}
